/**
 * MY ERP SHOP — End-to-End Microsoft Access (.mdb / .accdb) Extraction,
 * Multi-Module Smart Schema Classifier, Financial Reconciliation & Safe Import Mapper
 *
 * Architecture:
 * - Backend-first binary upload via `/api/migration/parse-access` (supports Windows Python/pyodbc,
 *   Linux mdbtools, and unlimited Node `mdb-reader`) with real upload progress & AbortSignal cancel.
 * - Automatic verified fallback to browser-native `mdb-reader` when deployed as a static SPA
 *   (e.g., Cloudflare Workers / offline Electron shell) where Express routes are not mounted.
 * - Strict binary Jet/ACE header validation before upload or parse (never parses .mdb as JSON/CSV).
 * - Full 20-module auto-classification for MY ERP SHOP (demoting auxiliary tables like ProPrevPrice)
 *   with pre-import preview, duplicate detection, and post-import financial reconciliation reports.
 */

export type ImportTargetModule = 'products' | 'customers' | 'suppliers' | 'opening_stock';

export type ErpMigrationModule =
  | 'branches'
  | 'employees'
  | 'customers'
  | 'suppliers'
  | 'products'
  | 'product_categories'
  | 'opening_stock'
  | 'mobile_inventory'
  | 'watch_inventory'
  | 'purchases'
  | 'purchase_returns'
  | 'sales'
  | 'sales_returns'
  | 'customer_ledger'
  | 'supplier_ledger'
  | 'cash_transactions'
  | 'bank_transactions'
  | 'expenses'
  | 'payments'
  | 'receipts'
  | 'unmapped';

export const ERP_MIGRATION_MODULE_LABELS: Record<ErpMigrationModule, string> = {
  branches: 'Branches',
  employees: 'Employees / Staff',
  customers: 'Customers',
  suppliers: 'Suppliers',
  products: 'Products / Accessories Inventory',
  product_categories: 'Product Categories',
  opening_stock: 'Opening Stock / Stock Master',
  mobile_inventory: 'Mobile IMEI / Serial Inventory',
  watch_inventory: 'Watch Inventory',
  purchases: 'Purchases',
  purchase_returns: 'Purchase Returns',
  sales: 'Sales / Invoices',
  sales_returns: 'Sales Returns',
  customer_ledger: 'Customer Ledger',
  supplier_ledger: 'Supplier Ledger',
  cash_transactions: 'Cash Transactions / Cashbook',
  bank_transactions: 'Bank Transactions',
  expenses: 'Expenses',
  payments: 'Payments / Payment Vouchers',
  receipts: 'Receipts / Collections',
  unmapped: 'Unmapped / Skip (Do Not Import)',
};

export interface MdbColumnSchema {
  name: string;
  type: string;
  size: number;
  nullable: boolean;
  isPrimaryKey: boolean;
  autoIncrement?: boolean;
}

export interface MdbRelationship {
  name: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
}

export interface ServerMdbCapabilities {
  platform: string;
  maxUploadBytes: number;
  nodeMdbReaderAvailable: boolean;
  pythonBinary: string | null;
  pyodbcAvailable: boolean;
  accessOdbcDriver: string | null;
  mdbToolsAvailable: boolean;
  recommendedEngine: string;
}

export interface ParsedMdbTable {
  name: string;
  columns: string[];
  columnDefs?: MdbColumnSchema[];
  primaryKeys?: string[];
  rows: Record<string, unknown>[];
  totalRows: number;
  truncated?: boolean;
}

export interface MdbParseProgress {
  stage: 'validating' | 'uploading' | 'reading' | 'initializing' | 'parsing' | 'done';
  message: string;
  percent: number;
  currentTable?: string;
  tableIndex?: number;
  totalTables?: number;
  rowsParsed?: number;
}

export interface MdbParseResult {
  fileName: string;
  fileSizeBytes: number;
  formatLabel: string;
  formatVersion?: string;
  creationDate?: string;
  engine?: string;
  engineNotes?: string[];
  tableNames: string[];
  tables: Record<string, ParsedMdbTable>;
  tableErrors: Record<string, string>;
  relationships?: MdbRelationship[];
  totalRowsAllTables: number;
}

export interface ImportColumnMapping {
  // Product / Opening Stock fields
  nameEn?: string;
  description?: string;
  localName?: string;
  barcode?: string;
  productCode?: string;
  purchasePrice?: string;
  stock?: string;
  sellingPrice?: string;
  mrp?: string;
  brand?: string;
  category?: string;
  unit?: string;
  supplierName?: string;
  ram?: string;
  storage?: string;
  historicalBarcodes?: string;
  historicalNames?: string;
  // Customer / Supplier fields
  partyName?: string;
  phone?: string;
  email?: string;
  address?: string;
  openingBalance?: string;
  partyCode?: string;
}

export interface NormalizedProductImportRow {
  nameEn: string;
  description?: string;
  localName?: string;
  barcode: string;
  productCode: string;
  purchasePrice: number | null;
  sellingPrice: number | null;
  mrp: number | null;
  stock: number | null;
  brand: string;
  category: string;
  unit?: string;
  supplierName?: string;
  ram?: string;
  storage?: string;
  historicalBarcodes: string[];
  historicalNames: string[];
}

export interface ColumnMappingValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface MdbImportFailedRecord {
  tableName: string;
  rowIndex: number;
  identifier: string;
  reason: string;
}

export interface NormalizedPartyImportRow {
  name: string;
  phone: string;
  email?: string;
  address?: string;
  code?: string;
  openingBalance: number;
}

export interface TableClassificationResult {
  tableName: string;
  module: ErpMigrationModule;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  priorityScore: number;
  mappedColumns: Record<string, string>;
  unmappedColumns: string[];
  isAuxiliary: boolean;
}

export interface MdbFinancialTotals {
  purchasesTotal: number;
  salesTotal: number;
  salesReturnsTotal: number;
  purchaseReturnsTotal: number;
  customerBalanceTotal: number;
  supplierBalanceTotal: number;
  cashInTotal: number;
  cashOutTotal: number;
  bankInTotal: number;
  bankOutTotal: number;
  expensesTotal: number;
  paymentsTotal: number;
  receiptsTotal: number;
  stockQtyTotal: number;
  openingBalanceTotal: number;
}

export interface FullMdbTablePreview {
  tableName: string;
  detectedModule: ErpMigrationModule;
  selectedModule: ErpMigrationModule;
  enabled: boolean;
  confidence: 'high' | 'medium' | 'low';
  reason: string;
  isAuxiliary: boolean;
  totalRows: number;
  validRows: number;
  skippedRows: number;
  missingFieldsCount: number;
  estimatedDuplicates: number;
  mappedColumns: Record<string, string>;
  unmappedColumns: string[];
  mappingValidation?: ColumnMappingValidationResult;
  primaryKeys: string[];
  columnDefs: MdbColumnSchema[];
  sampleRows: Record<string, unknown>[];
  mappedProductSamples?: NormalizedProductImportRow[];
  financialContribution: Partial<MdbFinancialTotals>;
}

export interface FullMdbMigrationPreview {
  fileName: string;
  fileSizeBytes: number;
  formatLabel: string;
  engine: string;
  totalTables: number;
  parsedTablesCount: number;
  failedTablesCount: number;
  totalRowsAllTables: number;
  totalValidRows: number;
  totalMissingFieldsCount: number;
  totalEstimatedDuplicates: number;
  hasBlockingMappingErrors: boolean;
  mappedModules: ErpMigrationModule[];
  unmappedTables: string[];
  tablePreviews: FullMdbTablePreview[];
  relationships: MdbRelationship[];
  enrichmentNotes?: string[];
  sourceFinancialTotals: MdbFinancialTotals;
}

export interface ErpFinancialSnapshot {
  purchasesTotal: number;
  salesTotal: number;
  salesReturnsTotal: number;
  purchaseReturnsTotal: number;
  customerBalanceTotal: number;
  supplierBalanceTotal: number;
  cashInTotal: number;
  cashOutTotal: number;
  bankInTotal: number;
  bankOutTotal: number;
  expensesTotal: number;
  paymentsTotal: number;
  receiptsTotal: number;
  stockQtyTotal: number;
  openingBalanceTotal: number;
}

export interface FinancialValidationMetric {
  key: keyof MdbFinancialTotals;
  label: string;
  sourceTotal: number;
  beforeErpTotal: number;
  afterErpTotal: number;
  actualDelta: number;
  discrepancy: number;
  matched: boolean;
}

export interface PostImportValidationReport {
  reportId: string;
  batchId: string;
  timestamp: string;
  sourceFileName: string;
  branchId: string;
  engine: string;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  duplicateCount?: number;
  failedCount: number;
  failedRecords?: MdbImportFailedRecord[];
  migratedModules: string[];
  unmappedTables: string[];
  unmappedColumnsByTable: Record<string, string[]>;
  metrics: FinancialValidationMetric[];
  hasDiscrepancy: boolean;
  warnings: string[];
}

export interface ExistingErpDuplicateIndex {
  branchNames?: Set<string>;
  employeeEmails?: Set<string>;
  employeeNames?: Set<string>;
  customerNames?: Set<string>;
  supplierNames?: Set<string>;
  productKeys?: Set<string>; // barcodes, codes, lowercased names
  mobileImeis?: Set<string>;
  watchKeys?: Set<string>;
  purchaseRefs?: Set<string>;
  purchaseReturnRefs?: Set<string>;
  saleRefs?: Set<string>;
  saleReturnRefs?: Set<string>;
  voucherRefs?: Set<string>;
  cashRefs?: Set<string>;
}

const PARSE_CHUNK_SIZE = 500;
export const MAX_CLIENT_MDB_BYTES = 150 * 1024 * 1024; // 150 MB

export class MigrationAbortedError extends Error {
  constructor(message = 'Upload or extraction was cancelled by user. (उपयोगकर्ता द्वारा रद्द किया गया।)') {
    super(message);
    this.name = 'MigrationAbortedError';
  }
}

/** Yields execution back to the browser/Node event loop so UI progress updates render smoothly. */
export function yieldToBrowser(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      window.setTimeout(resolve, 0);
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function roundMoney2(n: number): number {
  return Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
}

/**
 * Safely parses numeric values from Access Currency, Double, Decimal, Integer, or formatted strings
 * (e.g. "1,250.50", "QAR 45.00", "QR 120", "(25.00)") without ever returning NaN or Infinity.
 * Returns `null` when the cell is genuinely empty/unparseable so callers can distinguish missing vs explicit 0.
 */
export function parseSafeImportNumber(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'bigint') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  if (typeof raw === 'boolean') {
    return raw ? 1 : 0;
  }
  const str = String(raw).trim();
  if (!str) return null;

  const isParenNegative = /^\(.*\)$/.test(str);
  let cleaned = str
    .replace(/[()]/g, '')
    .replace(/,/g, '')
    .replace(/(?:QAR|QR|USD|INR|NPR|AED|SAR|RS\.?|د\.ق|ر\.ق|\$|€|£|₹)/gi, '')
    .replace(/\s+/g, '');

  const match = cleaned.match(/^[-+]?\d*(?:\.\d+)?$/);
  if (!match || cleaned === '' || cleaned === '-' || cleaned === '+' || cleaned === '.') {
    const fallbackToken = cleaned.match(/[-+]?\d+(?:\.\d+)?/);
    if (!fallbackToken) return null;
    cleaned = fallbackToken[0];
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return null;
  const finalVal = isParenNegative ? -Math.abs(parsed) : parsed;
  return Math.round(finalVal * 10000) / 10000;
}

/** Safely parses legacy Access date formats into YYYY-MM-DD (falls back to today only when requested). */
export function parseSafeImportDate(raw: unknown, fallbackToday = true): string {
  const today = new Date().toISOString().split('T')[0];
  if (raw === null || raw === undefined || raw === '') return fallbackToday ? today : '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().split('T')[0];
  }
  const str = String(raw).trim();
  if (!str) return fallbackToday ? today : '';
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  // DD/MM/YYYY or MM/DD/YYYY
  const slashMatch = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    let yr = Number(slashMatch[3]);
    if (yr < 100) yr += yr >= 70 ? 1900 : 2000;
    const month = p1 > 12 ? p2 : p2 > 12 ? p1 : p2;
    const day = p1 > 12 ? p1 : p2 > 12 ? p2 : p1;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${String(yr).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const dt = new Date(str);
  if (!Number.isNaN(dt.getTime()) && dt.getFullYear() >= 1980 && dt.getFullYear() <= 2100) {
    return dt.toISOString().split('T')[0];
  }
  return fallbackToday ? today : '';
}

/** Cleans any Microsoft Access cell value into pure, JSON-serializable, Firestore-safe primitives. */
export function sanitizeCellValue(v: unknown): string | number | boolean {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : '';
  }
  if (typeof v === 'boolean') return v;
  if (typeof v === 'bigint') {
    const asNum = Number(v);
    return Number.isSafeInteger(asNum) ? asNum : v.toString();
  }
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return '';
    return v.toISOString().split('T')[0];
  }
  if (v instanceof Uint8Array || ArrayBuffer.isView(v)) {
    return `[Binary ${v.byteLength} bytes]`;
  }
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  return String(v).replace(/\u0000/g, '').trim();
}

/** Validates Microsoft Access Jet/ACE binary signature at bytes 4..23 with bilingual error diagnostics. */
export function detectAccessBinaryFormat(bytes: Uint8Array): { valid: boolean; label: string; isAce?: boolean; error?: string } {
  if (bytes.byteLength === 0) {
    return {
      valid: false,
      label: 'Empty',
      error:
        'Selected .mdb file is empty (0 bytes). Choose a valid Microsoft Access backup file. (फाइल खाली 0 bytes है।)',
    };
  }
  if (bytes.byteLength < 64) {
    return {
      valid: false,
      label: 'Invalid',
      error: `File is too small (${bytes.byteLength} bytes) to be a valid Microsoft Access (.mdb) database. (फाइल बहुत छोटी या अधूरी है।)`,
    };
  }
  if (bytes.byteLength > MAX_CLIENT_MDB_BYTES) {
    return {
      valid: false,
      label: 'Oversized',
      error: `File size (${(bytes.byteLength / (1024 * 1024)).toFixed(1)} MB) exceeds 150 MB safety limit.`,
    };
  }

  const headText = Array.from(bytes.slice(0, 32))
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : ''))
    .join('');
  const sigText = Array.from(bytes.slice(4, 24))
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : ''))
    .join('');

  if (sigText.includes('Standard Jet DB')) {
    return { valid: true, label: 'Microsoft Access Jet (.mdb)', isAce: false };
  }
  if (sigText.includes('Standard ACE DB')) {
    return { valid: true, label: 'Microsoft Access ACE (.accdb / .mdb)', isAce: true };
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return {
      valid: false,
      label: 'ZIP/XLSX',
      error:
        'This file is a ZIP / Excel (.xlsx) archive renamed as .mdb, not a Microsoft Access database. Upload it as .xlsx instead. (यह .mdb नहीं बल्कि Excel/ZIP फाइल है।)',
    };
  }
  if (headText.startsWith('SQLite format 3')) {
    return {
      valid: false,
      label: 'SQLite',
      error:
        'This file is a SQLite database, not a Microsoft Access (.mdb) file. (यह SQLite फाइल है, Microsoft Access .mdb नहीं।)',
    };
  }
  const trimmedHead = headText.trim();
  if (trimmedHead.startsWith('{') || trimmedHead.startsWith('[') || trimmedHead.startsWith('<')) {
    return {
      valid: false,
      label: 'Text/JSON/HTML',
      error:
        'This file contains plain text / JSON / HTML instead of Microsoft Access binary database bytes. (यह टेक्स्ट/JSON/HTML फाइल है, असली .mdb डेटाबेस नहीं।)',
    };
  }
  return {
    valid: false,
    label: 'Unknown Binary',
    error:
      'Invalid or corrupted Microsoft Access database header ("Standard Jet DB" or "Standard ACE DB" signature missing). (अमान्य या करप्ट .mdb फाइल हेडर।)',
  };
}

function extractRelationshipsFromReader(reader: any): MdbRelationship[] {
  const relationships: MdbRelationship[] = [];
  try {
    const allNames: string[] = reader.getTableNames({ normalTables: true, systemTables: true, linkedTables: false });
    if (!allNames.includes('MSysRelationships')) return relationships;
    const relTable = reader.getTable('MSysRelationships');
    const relRows: Record<string, any>[] = relTable.getData() || [];
    for (const r of relRows) {
      const fromTable = String(r.szObject || '').trim();
      const fromColumn = String(r.szColumn || '').trim();
      const toTable = String(r.szReferencedObject || '').trim();
      const toColumn = String(r.szReferencedColumn || '').trim();
      if (!fromTable || !toTable || fromTable.startsWith('MSys') || toTable.startsWith('MSys')) continue;
      relationships.push({
        name: String(r.szRelationship || `${fromTable}_${toTable}`).trim(),
        fromTable,
        fromColumn,
        toTable,
        toColumn,
      });
    }
  } catch {
    // MSysRelationships may be absent in simple .mdb backups
  }
  return relationships;
}

function extractColumnSchemaFromTable(table: any, columns: string[]): { columnDefs: MdbColumnSchema[]; primaryKeys: string[] } {
  const columnDefs: MdbColumnSchema[] = [];
  const primaryKeys: string[] = [];
  try {
    const rawCols: any[] = typeof table.getColumns === 'function' ? table.getColumns() : [];
    for (const c of rawCols) {
      const autoInc = Boolean(c?.autoLong || c?.autoUUID);
      if (autoInc && c?.name) primaryKeys.push(String(c.name));
      columnDefs.push({
        name: String(c?.name || ''),
        type: String(c?.type || 'text'),
        size: Number(c?.size || 0),
        nullable: Boolean(c?.nullable ?? true),
        isPrimaryKey: autoInc,
        autoIncrement: autoInc,
      });
    }
  } catch {
    for (const col of columns) {
      columnDefs.push({ name: col, type: 'text', size: 0, nullable: true, isPrimaryKey: false });
    }
  }

  if (primaryKeys.length === 0) {
    const heuristicPk = columns.find((c) => /^(id|code|item_?id|prod_?id|cust_?id|supp_?id|inv_?id|bill_?id|slno|sno)$/i.test(c.trim()));
    if (heuristicPk) {
      primaryKeys.push(heuristicPk);
      const found = columnDefs.find((d) => d.name === heuristicPk);
      if (found) found.isPrimaryKey = true;
    }
  }

  return { columnDefs, primaryKeys };
}

/**
 * Queries the Express backend for available server-side Access extraction engines
 * (Python pyodbc, Access ODBC driver, mdbtools, Node mdb-reader).
 * Returns null cleanly when running on a static host (e.g. Cloudflare Workers) without Express.
 */
export async function fetchServerMdbCapabilities(
  authToken?: string | null,
  role?: string
): Promise<ServerMdbCapabilities | null> {
  if (typeof fetch === 'undefined') return null;
  try {
    const headers: Record<string, string> = {};
    if (authToken) headers['Authorization'] = `Bearer ${authToken}`;
    if (role) headers['x-erp-role'] = role;
    const resp = await fetch('/api/migration/capabilities', {
      method: 'GET',
      headers,
    });
    const contentType = resp.headers.get('content-type') || '';
    if (!resp.ok || !contentType.includes('application/json')) {
      return null;
    }
    const json = await resp.json();
    if (json?.ok && json?.capabilities) {
      return json.capabilities as ServerMdbCapabilities;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Backend-first binary .MDB/.ACCDB upload & extraction with live upload progress,
 * AbortSignal cancellation support, strict header pre-check, and verified browser fallback
 * ONLY when backend Express endpoints are unavailable (e.g., static Cloudflare deployment).
 */
export async function uploadAndParseMdb(
  file: File,
  options?: {
    password?: string;
    authToken?: string | null;
    role?: string;
    signal?: AbortSignal;
    onProgress?: (progress: MdbParseProgress) => void;
    preferClientOnly?: boolean;
  }
): Promise<MdbParseResult> {
  const onProgress = options?.onProgress;
  const signal = options?.signal;

  if (signal?.aborted) {
    throw new MigrationAbortedError();
  }

  if (!file || file.size === 0) {
    throw new Error(
      'The selected .mdb file is empty (0 bytes). Select a valid Microsoft Access database file. (फाइल खाली 0 bytes है।)'
    );
  }
  if (file.size > MAX_CLIENT_MDB_BYTES) {
    throw new Error(
      `File "${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)} MB, which exceeds the 150 MB safety limit.`
    );
  }

  onProgress?.({
    stage: 'validating',
    message: `Validating binary header of "${file.name}"...`,
    percent: 4,
  });

  // Pre-validate first 64 bytes immediately so invalid/corrupt files never waste upload bandwidth
  let headerSlice: Uint8Array;
  try {
    const headBuf = await file.slice(0, 64).arrayBuffer();
    headerSlice = new Uint8Array(headBuf);
  } catch (err: any) {
    throw new Error(`Unable to read file "${file.name}": ${err?.message || String(err)}`);
  }

  if (signal?.aborted) {
    throw new MigrationAbortedError();
  }

  const sig = detectAccessBinaryFormat(headerSlice);
  if (!sig.valid) {
    throw new Error(sig.error || 'Unsupported or corrupted Microsoft Access database file.');
  }

  // Try backend Express endpoint first when authenticated and XMLHttpRequest is available
  const canTryServer =
    !options?.preferClientOnly &&
    typeof XMLHttpRequest !== 'undefined' &&
    Boolean(options?.authToken);

  if (canTryServer) {
    try {
      const serverResult = await new Promise<MdbParseResult | null>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        let settled = false;

        const finishResolve = (val: MdbParseResult | null) => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          resolve(val);
        };
        const finishReject = (err: Error) => {
          if (settled) return;
          settled = true;
          signal?.removeEventListener('abort', onAbort);
          reject(err);
        };

        const onAbort = () => {
          try {
            xhr.abort();
          } catch {
            // ignore
          }
          finishReject(new MigrationAbortedError());
        };

        if (signal) {
          if (signal.aborted) {
            onAbort();
            return;
          }
          signal.addEventListener('abort', onAbort, { once: true });
        }

        xhr.open('POST', '/api/migration/parse-access', true);
        xhr.setRequestHeader('Content-Type', 'application/octet-stream');
        xhr.setRequestHeader('x-file-name', file.name.slice(0, 200));
        if (options?.authToken) {
          xhr.setRequestHeader('Authorization', `Bearer ${options.authToken}`);
        }
        if (options?.role) {
          xhr.setRequestHeader('x-erp-role', options.role);
        }
        if (options?.password?.trim()) {
          try {
            xhr.setRequestHeader('x-mdb-password', btoa(unescape(encodeURIComponent(options.password.trim()))));
          } catch {
            xhr.setRequestHeader('x-mdb-password', options.password.trim());
          }
        }

        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const pct = Math.min(55, Math.max(8, Math.round((ev.loaded / ev.total) * 50) + 5));
            onProgress?.({
              stage: 'uploading',
              message: `Uploading "${file.name}" to migration engine (${(ev.loaded / (1024 * 1024)).toFixed(2)} / ${(ev.total / (1024 * 1024)).toFixed(2)} MB)...`,
              percent: pct,
            });
          }
        };

        xhr.upload.onload = () => {
          onProgress?.({
            stage: 'parsing',
            message: `Extracting tables, schema & relationships on server...`,
            percent: 65,
          });
        };

        xhr.onabort = () => {
          finishReject(new MigrationAbortedError());
        };

        xhr.onerror = () => {
          // Network unreachable / static host -> allow safe fallback to browser parser
          finishResolve(null);
        };

        xhr.onload = () => {
          const contentType = xhr.getResponseHeader('content-type') || '';
          const isJson = contentType.includes('application/json');

          // Static SPA hosts (Cloudflare Workers / Electron static server) return 404/405/HTML for /api/*
          if (xhr.status === 404 || xhr.status === 405 || !isJson) {
            finishResolve(null);
            return;
          }

          let body: any = null;
          try {
            body = JSON.parse(xhr.responseText || '{}');
          } catch {
            finishResolve(null);
            return;
          }

          if (xhr.status >= 200 && xhr.status < 300 && body?.ok && body?.tables) {
            const sortedNames = sortTableNamesByBusinessPriority(
              Array.isArray(body.tableNames) ? body.tableNames : Object.keys(body.tables),
              body.tables
            );
            onProgress?.({
              stage: 'done',
              message: `Extracted ${sortedNames.length} table(s), ${Number(body.totalRowsAllTables || 0).toLocaleString()} total row(s) via ${body.engine || 'server'}.`,
              percent: 100,
              totalTables: sortedNames.length,
              rowsParsed: Number(body.totalRowsAllTables || 0),
            });
            finishResolve({
              fileName: body.fileName || file.name,
              fileSizeBytes: Number(body.fileSizeBytes || file.size),
              formatLabel: body.formatLabel || sig.label,
              formatVersion: body.formatVersion || '',
              creationDate: body.creationDate || '',
              engine: body.engine || 'server-mdb-reader',
              engineNotes: Array.isArray(body.engineNotes) ? body.engineNotes : [],
              tableNames: sortedNames,
              tables: body.tables,
              tableErrors: body.tableErrors || {},
              relationships: Array.isArray(body.relationships) ? body.relationships : [],
              totalRowsAllTables: Number(body.totalRowsAllTables || 0),
            });
            return;
          }

          // Auth error (401) -> fall back to client parser if offline/unlinked
          if (xhr.status === 401) {
            finishResolve(null);
            return;
          }

          // Genuine 400/403/413/500 backend error -> surface clearly!
          finishReject(new Error(body?.error || `Server MDB extraction failed (HTTP ${xhr.status}).`));
        };

        xhr.send(file);
      });

      if (serverResult) {
        return serverResult;
      }
    } catch (err) {
      if (err instanceof MigrationAbortedError) throw err;
      // Re-throw genuine validation / permission / corrupted errors from server
      throw err;
    }
  }

  // Fallback: Browser-native full-schema MDB reader (works on Cloudflare Workers & offline)
  const clientResult = await parseMdbFileInBrowser(file, {
    password: options?.password,
    signal,
    onProgress,
  });
  return {
    ...clientResult,
    engine: 'browser-mdb-reader',
    engineNotes: [
      ...(clientResult.engineNotes || []),
      'Parsed using verified client-side Jet/ACE binary engine (backend API unavailable on this static host).',
    ],
  };
}

/**
 * Lazily loads `buffer` polyfill + `mdb-reader` and parses an `.mdb` (or `.accdb`) File
 * directly in the browser from ArrayBuffer in non-blocking chunks with full schema,
 * primary keys, relationships, and ZERO silent row truncation.
 */
export async function parseMdbFileInBrowser(
  file: File,
  options?: {
    password?: string;
    signal?: AbortSignal;
    onProgress?: (progress: MdbParseProgress) => void;
  }
): Promise<MdbParseResult> {
  const onProgress = options?.onProgress;
  const signal = options?.signal;
  if (signal?.aborted) throw new MigrationAbortedError();

  if (!file || file.size === 0) {
    throw new Error(
      'The selected .mdb file is empty (0 bytes). Please choose a valid Microsoft Access database file. (फाइल खाली 0 bytes है।)'
    );
  }

  onProgress?.({
    stage: 'reading',
    message: `Reading "${file.name}" (${(file.size / (1024 * 1024)).toFixed(2)} MB)...`,
    percent: 5,
  });

  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await file.arrayBuffer();
  } catch (readErr: any) {
    throw new Error(`Failed to read file "${file.name}": ${readErr?.message || String(readErr)}`);
  }

  if (signal?.aborted) throw new MigrationAbortedError();

  const rawBytes = new Uint8Array(arrayBuffer);
  const sig = detectAccessBinaryFormat(rawBytes);
  if (!sig.valid) {
    throw new Error(sig.error || 'Unsupported or corrupted Microsoft Access database file.');
  }

  onProgress?.({
    stage: 'initializing',
    message: `Initializing Access parser (${sig.label})...`,
    percent: 15,
  });
  await yieldToBrowser();
  if (signal?.aborted) throw new MigrationAbortedError();

  let BufferCtor: typeof import('buffer').Buffer;
  let MDBReaderCtor: any;
  try {
    const g = globalThis as Record<string, any>;
    if (typeof g.global === 'undefined') {
      g.global = globalThis;
    }
    if (typeof g.process === 'undefined') {
      g.process = {
        browser: true,
        env: {},
        version: '',
        versions: {},
        stdout: null,
        stderr: null,
        nextTick: (fn: (...args: any[]) => void, ...args: any[]) => {
          Promise.resolve().then(() => fn(...args));
        },
      };
    } else if (typeof g.process.nextTick !== 'function') {
      g.process.nextTick = (fn: (...args: any[]) => void, ...args: any[]) => {
        Promise.resolve().then(() => fn(...args));
      };
    }
    const bufferMod = await import('buffer');
    BufferCtor = bufferMod.Buffer;
    if (typeof g.Buffer === 'undefined') {
      g.Buffer = BufferCtor;
    }
    const mdbMod: any = await import('mdb-reader');
    MDBReaderCtor = mdbMod.default || mdbMod;
  } catch (loadErr: any) {
    throw new Error(`Unable to load browser MDB parser module: ${loadErr?.message || String(loadErr)}`);
  }

  let reader: any;
  try {
    const nodeCompatibleBuffer = BufferCtor.from(rawBytes);
    const pwd = options?.password?.trim();
    reader = pwd ? new MDBReaderCtor(nodeCompatibleBuffer, { password: pwd }) : new MDBReaderCtor(nodeCompatibleBuffer);
  } catch (openErr: any) {
    const rawMsg = openErr?.message || String(openErr);
    if (/password|encrypt|codec|decrypt/i.test(rawMsg)) {
      throw new Error(
        `Access database is encrypted or password-protected (${rawMsg}). Enter the database password and retry, or run on Windows Desktop with Access ODBC driver. (पासवर्ड-प्रोटेक्टेड या एन्क्रिप्टेड .mdb फाइल।)`
      );
    }
    throw new Error(`Failed to open Access database "${file.name}": ${rawMsg}`);
  }

  let rawTableNames: string[] = [];
  try {
    rawTableNames = (reader.getTableNames() as string[]).filter(
      (name) => name && !name.startsWith('MSys') && !name.startsWith('~') && !name.startsWith('USys')
    );
  } catch (tblListErr: any) {
    throw new Error(`Failed to read table list from "${file.name}": ${tblListErr?.message || String(tblListErr)}`);
  }

  if (rawTableNames.length === 0) {
    throw new Error(
      `No readable user tables found in "${file.name}". Only system tables exist or the database is empty. (इस .mdb फाइल में कोई यूज़र टेबल नहीं मिली।)`
    );
  }

  const relationships = extractRelationshipsFromReader(reader);
  const tables: Record<string, ParsedMdbTable> = {};
  const tableErrors: Record<string, string> = {};
  let totalRowsAllTables = 0;

  for (let tIdx = 0; tIdx < rawTableNames.length; tIdx++) {
    if (signal?.aborted) throw new MigrationAbortedError();
    const tableName = rawTableNames[tIdx];
    const basePercent = 20 + Math.round((tIdx / rawTableNames.length) * 75);
    onProgress?.({
      stage: 'parsing',
      message: `Parsing table ${tIdx + 1}/${rawTableNames.length}: "${tableName}"...`,
      percent: basePercent,
      currentTable: tableName,
      tableIndex: tIdx + 1,
      totalTables: rawTableNames.length,
      rowsParsed: totalRowsAllTables,
    });
    await yieldToBrowser();

    try {
      const table = reader.getTable(tableName);
      const columns: string[] = table.getColumnNames();
      const { columnDefs, primaryKeys } = extractColumnSchemaFromTable(table, columns);
      const reportedRowCount: number = typeof table.rowCount === 'number' ? table.rowCount : 0;
      const rows: Record<string, unknown>[] = [];
      let offset = 0;

      // Chunked unlimited row reading — NO silent 5,000 or 50,000 row truncation
      while (true) {
        if (signal?.aborted) throw new MigrationAbortedError();
        let rawChunk: Record<string, unknown>[];
        try {
          rawChunk = table.getData({ rowOffset: offset, rowLimit: PARSE_CHUNK_SIZE });
        } catch (chunkErr: any) {
          if (offset === 0) {
            rawChunk = table.getData();
          } else {
            throw chunkErr;
          }
        }

        if (!rawChunk || rawChunk.length === 0) break;

        for (let rIdx = 0; rIdx < rawChunk.length; rIdx++) {
          const rawRow = rawChunk[rIdx];
          const cleanRow: Record<string, unknown> = {};
          for (let cIdx = 0; cIdx < columns.length; cIdx++) {
            const col = columns[cIdx];
            cleanRow[col] = sanitizeCellValue(rawRow[col]);
          }
          for (const [k, v] of Object.entries(rawRow)) {
            if (!(k in cleanRow)) {
              cleanRow[k] = sanitizeCellValue(v);
            }
          }
          rows.push(cleanRow);
        }

        offset += rawChunk.length;
        if (rawChunk.length < PARSE_CHUNK_SIZE) break;
        onProgress?.({
          stage: 'parsing',
          message: `Parsing "${tableName}" (${rows.length.toLocaleString()} rows)...`,
          percent: Math.min(95, basePercent + Math.round((1 / rawTableNames.length) * 40)),
          currentTable: tableName,
          tableIndex: tIdx + 1,
          totalTables: rawTableNames.length,
          rowsParsed: totalRowsAllTables + rows.length,
        });
        await yieldToBrowser();
      }

      tables[tableName] = {
        name: tableName,
        columns,
        columnDefs,
        primaryKeys,
        rows,
        totalRows: Math.max(reportedRowCount, rows.length),
        truncated: false,
      };
      totalRowsAllTables += rows.length;
    } catch (tblErr: any) {
      if (tblErr instanceof MigrationAbortedError) throw tblErr;
      tableErrors[tableName] = tblErr?.message || String(tblErr);
    }
  }

  const parsedTableNames = Object.keys(tables);
  if (parsedTableNames.length === 0) {
    const firstErr = Object.entries(tableErrors)
      .slice(0, 3)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' | ');
    throw new Error(
      `Could not extract rows from any table in "${file.name}". Details: ${firstErr || 'Unknown parser error'}`
    );
  }

  const sortedTableNames = sortTableNamesByBusinessPriority(parsedTableNames, tables);

  let creationDate = '';
  try {
    const d = reader.creationDate?.();
    if (d instanceof Date && !Number.isNaN(d.getTime())) creationDate = d.toISOString();
  } catch {
    // ignore
  }

  onProgress?.({
    stage: 'done',
    message: `Parsed ${sortedTableNames.length} table(s), ${totalRowsAllTables.toLocaleString()} total row(s).`,
    percent: 100,
    totalTables: sortedTableNames.length,
    rowsParsed: totalRowsAllTables,
  });

  return {
    fileName: file.name,
    fileSizeBytes: file.size,
    formatLabel: sig.label,
    formatVersion: String(reader.version || ''),
    creationDate,
    engine: 'browser-mdb-reader',
    engineNotes: [],
    tableNames: sortedTableNames,
    tables,
    tableErrors,
    relationships,
    totalRowsAllTables,
  };
}

/** Downloads parsed MDB table(s) as clean, formatted JSON for inspection, backup, or offline reuse. */
export function downloadParsedMdbJson(
  fileName: string,
  tables: Record<string, ParsedMdbTable>,
  selectedTableName?: string
): void {
  const baseName = fileName.replace(/\.(mdb|accdb|xlsx|xls|csv|json)$/i, '') || 'access_export';
  let payload: unknown;
  let outFileName: string;

  if (selectedTableName && tables[selectedTableName]) {
    payload = tables[selectedTableName].rows;
    const safeTbl = selectedTableName.replace(/[^a-zA-Z0-9_-]+/g, '_');
    outFileName = `${baseName}_${safeTbl}.json`;
  } else {
    const compactTables: Record<string, Record<string, unknown>[]> = {};
    for (const [tName, tObj] of Object.entries(tables)) {
      compactTables[tName] = tObj.rows;
    }
    payload = {
      sourceFile: fileName,
      exportedAt: new Date().toISOString(),
      tableCount: Object.keys(compactTables).length,
      tables: compactTables,
    };
    outFileName = `${baseName}_all_tables.json`;
  }

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = outFileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// ============================================================================
// SMART MULTI-ALIAS COLUMN MAPPING (Preserves Purchase Cost, Quantity, Price)
// ============================================================================

function normalizeHeaderKey(col: string): string {
  return col.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function findMatchingColumn(columns: string[], exactAliases: string[], partialAliases: string[] = []): string | undefined {
  const normalizedMap = columns.map((orig) => ({ orig, norm: normalizeHeaderKey(orig) }));

  for (const alias of exactAliases) {
    const target = normalizeHeaderKey(alias);
    const hit = normalizedMap.find((c) => c.norm === target);
    if (hit) return hit.orig;
  }

  for (const alias of partialAliases) {
    const target = normalizeHeaderKey(alias);
    const hit = normalizedMap.find((c) => c.norm.includes(target));
    if (hit) return hit.orig;
  }
  return undefined;
}

/** Auto-detects column mapping for Access / Excel / CSV / JSON rows. */
export function detectImportColumnMapping(
  columns: string[],
  targetModule: ImportTargetModule
): ImportColumnMapping {
  if (targetModule === 'customers' || targetModule === 'suppliers') {
    return {
      partyName: findMatchingColumn(
        columns,
        [
          'name', 'customerName', 'supplierName', 'partyName', 'accountName', 'ledgerName',
          'companyName', 'fullName', 'clientName', 'vendorName', 'custName', 'suppName',
          'supName', 'accName', 'ledName', 'acName', 'title',
        ],
        ['custname', 'suppname', 'supname', 'partyname', 'vendor', 'client', 'accname', 'ledname', 'account', 'name']
      ),
      phone: findMatchingColumn(
        columns,
        ['phone', 'mobile', 'phoneNo', 'mobileNo', 'tel', 'telephone', 'contact', 'contactNo', 'whatsapp', 'cell', 'mobNo', 'phNo'],
        ['phone', 'mobile', 'tel', 'contact', 'mob']
      ),
      email: findMatchingColumn(columns, ['email', 'emailId', 'eMail', 'mail'], ['email']),
      address: findMatchingColumn(columns, ['address', 'addr', 'address1', 'location', 'city', 'street', 'area'], ['address', 'addr', 'location', 'city']),
      openingBalance: findMatchingColumn(
        columns,
        ['openingBalance', 'openBal', 'opBal', 'balance', 'closingBalance', 'clBal', 'currentBalance', 'due', 'outstanding', 'amount', 'drBal', 'crBal'],
        ['balance', 'bal', 'due', 'outstanding']
      ),
      partyCode: findMatchingColumn(
        columns,
        ['code', 'partyCode', 'custCode', 'suppCode', 'supCode', 'accountCode', 'accCode', 'ledCode', 'id'],
        ['code']
      ),
    };
  }

  // 1. Product Name (strictly separate from Description & never mis-mapped to Barcode)
  const nameEnPrimary = findMatchingColumn(
    columns,
    [
      'nameEn', 'productName', 'itemName', 'prodName', 'prdName', 'itmName', 'proName',
      'product', 'item', 'name', 'title', 'particulars', 'articleName', 'article', 'modelName',
    ],
    ['productname', 'itemname', 'prodname', 'prdname', 'itmname', 'proname', 'title', 'name']
  );

  // 2. Description (kept strictly separate from Product Name whenever both exist)
  const colsWithoutName = nameEnPrimary ? columns.filter((c) => c !== nameEnPrimary) : columns;
  const description = findMatchingColumn(
    colsWithoutName,
    [
      'description', 'itemDesc', 'itemDescription', 'productDescription', 'prodDesc',
      'shortDesc', 'longDesc', 'details', 'specs', 'specification', 'remarks', 'notes', 'memo',
    ],
    ['description', 'itemdesc', 'proddesc', 'detail', 'spec', 'remark', 'memo']
  );

  // Only fall back to Description as Product Name when NO dedicated name column exists at all
  const nameEn = nameEnPrimary || description;
  const finalDescription = description && description !== nameEn ? description : undefined;

  const localName = findMatchingColumn(
    columns,
    ['localName', 'arabicName', 'nameAr', 'itemNameAr', 'secondName', 'altName', 'otherName', 'arName', 'arbName'],
    ['arabic', 'localname', 'namear', 'arb']
  );

  const barcode = findMatchingColumn(
    columns,
    ['_resolvedBarcode', 'barcode', 'barCode', 'ean', 'ean13', 'upc', 'scanCode', 'itemBarcode', 'barcodeNo', 'code128', 'bCode'],
    ['barcode', 'ean', 'upc']
  );

  const productCode = findMatchingColumn(
    columns,
    ['productCode', 'itemCode', 'sku', 'code', 'partNo', 'partNumber', 'modelNo', 'refCode', 'prodCode', 'prdCode', 'itmCode', 'itemNo', 'itemId', 'productId', 'prodId', 'proCode'],
    ['itemcode', 'productcode', 'productid', 'prdcode', 'itmcode', 'procode', 'sku', 'partno', 'itemno']
  );

  const purchasePrice = findMatchingColumn(
    columns,
    [
      'purchasePrice', 'purchaseRate', 'costPrice', 'cost', 'buyPrice', 'buyingPrice', 'unitCost',
      'pRate', 'pPrice', 'purRate', 'purPrice', 'landedCost', 'landingCost', 'avgCost', 'averageCost',
      'netCost', 'wholesaleCost', 'cp', 'purchaseCost', 'lastCost', 'stdCost', 'costRate', 'lCost',
    ],
    ['purchaseprice', 'purchaserate', 'purchasecost', 'purrate', 'costprice', 'unitcost', 'buyprice', 'landedcost', 'landingcost', 'avgcost', 'cost']
  );

  const stock = findMatchingColumn(
    columns,
    [
      '_resolvedStock', 'totalQty', 'qtyInMain', 'stock', 'qty', 'quantity', 'stockQty', 'openingStock', 'closingStock', 'balanceQty', 'balQty',
      'inStock', 'currentStock', 'availableQty', 'onHand', 'qtyOnHand', 'opStock', 'clStock', 'opQty', 'clQty', 'mainQty',
      'units', 'pcs', 'count', 'stockInHand', 'totQty', 'physQty', 'handQty',
    ],
    ['totalqty', 'qtyinmain', 'stockqty', 'openingstock', 'closingstock', 'balanceqty', 'quantity', 'stock', 'qty', 'onhand']
  );

  const sellingPrice = findMatchingColumn(
    columns,
    [
      'sellingPrice', 'salePrice', 'salesPrice', 'salesRate', 'saleRate', 'salRate', 'unitPrice', 'retailPrice',
      'price', 'sRate', 'sPrice', 'sellPrice', 'sellRate', 'rate', 'sp', 'netPrice', 'cashPrice',
      'retailRate', 'sellingRate', 'posPrice', 'mrpRate',
    ],
    ['sellingprice', 'saleprice', 'salesrate', 'salerate', 'salrate', 'retailprice', 'unitprice', 'sellprice', 'price', 'rate']
  );

  const mrp = findMatchingColumn(
    columns,
    ['mrp', 'barcodePrice', 'printPrice', 'maxRetailPrice', 'listPrice', 'tagPrice', 'labelPrice'],
    ['mrp', 'tagprice', 'listprice']
  );

  const brand = findMatchingColumn(
    columns,
    ['_resolvedBrandName', 'brand', 'brandName', 'company', 'make', 'manufacturer'],
    ['brand', 'make']
  );
  const category = findMatchingColumn(
    columns,
    ['_resolvedCategoryName', 'category', 'categoryId', 'categoryName', 'catName', 'group', 'groupName', 'grpName', 'itemGroup', 'department', 'type'],
    ['category', 'group', 'dept']
  );
  const unit = findMatchingColumn(
    columns,
    ['unitMeasure', 'unit', 'uom', 'unitName', 'baseUnit'],
    ['unitmeasure', 'uom']
  );
  const supplierName = findMatchingColumn(
    columns,
    [
      '_resolvedSupplierName', 'supplierName', 'suppName', 'supName', 'vendorName',
      'supplier', 'vendor', 'distributorName', 'distributor', 'partyName',
    ],
    ['supplier', 'suppname', 'vendor', 'distributor']
  );
  const ram = findMatchingColumn(columns, ['ram', 'memory'], ['ram']);
  const storage = findMatchingColumn(columns, ['storage', 'rom', 'capacity', 'gb'], ['storage', 'capacity']);
  const historicalBarcodes = findMatchingColumn(columns, ['historicalBarcodes', 'oldBarcodes', 'altBarcodes']);
  const historicalNames = findMatchingColumn(columns, ['historicalNames', 'oldNames', 'altNames']);

  return {
    nameEn,
    description: finalDescription,
    localName,
    barcode,
    productCode,
    purchasePrice,
    stock,
    sellingPrice,
    mrp,
    brand,
    category,
    unit,
    supplierName,
    ram,
    storage,
    historicalBarcodes,
    historicalNames,
  };
}

/**
 * Validates product column mapping BEFORE import to prevent barcode-only / empty product imports
 * or mis-mapped columns (e.g. Barcode mapped as Product Name or Price).
 */
export function validateProductColumnMapping(
  columns: string[],
  mapping: ImportColumnMapping
): ColumnMappingValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const colSet = new Set(columns);

  if (!mapping.nameEn || !colSet.has(mapping.nameEn)) {
    errors.push(
      'Product Name column is not mapped. Map a valid Product Name column before importing (barcode-only/empty imports are blocked).'
    );
  }
  if (mapping.nameEn && mapping.barcode && mapping.nameEn === mapping.barcode) {
    errors.push(
      `Invalid mapping: Product Name and Barcode are both mapped to "${mapping.nameEn}". Select separate columns.`
    );
  }
  if (mapping.nameEn && mapping.description && mapping.nameEn === mapping.description) {
    warnings.push(
      `Product Name and Description both point to "${mapping.nameEn}". Map Description to its own column if available.`
    );
  }
  if (mapping.purchasePrice && mapping.barcode && mapping.purchasePrice === mapping.barcode) {
    errors.push(`Invalid mapping: Purchase Price cannot be mapped to Barcode column "${mapping.barcode}".`);
  }
  if (mapping.sellingPrice && mapping.barcode && mapping.sellingPrice === mapping.barcode) {
    errors.push(`Invalid mapping: Sale Price cannot be mapped to Barcode column "${mapping.barcode}".`);
  }
  if (mapping.stock && mapping.barcode && mapping.stock === mapping.barcode) {
    errors.push(`Invalid mapping: Quantity cannot be mapped to Barcode column "${mapping.barcode}".`);
  }
  if (mapping.nameEn && /^(barcode|bar_?code|ean|ean13|upc)$/i.test(mapping.nameEn.trim())) {
    errors.push(
      `Invalid mapping: "${mapping.nameEn}" appears to be a Barcode column, not Product Name. Please map the true Product Name column.`
    );
  }

  if (!mapping.barcode) warnings.push('Barcode column not detected.');
  if (!mapping.purchasePrice) warnings.push('Purchase Price column not detected.');
  if (!mapping.sellingPrice) warnings.push('Sale Price column not detected.');
  if (!mapping.stock) warnings.push('Quantity/Stock column not detected.');
  if (!mapping.supplierName) warnings.push('Supplier Name column not detected.');

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

function readMappedValue(row: Record<string, unknown>, mappedCol?: string, fallbackKeys: string[] = []): unknown {
  if (mappedCol && mappedCol in row) {
    return row[mappedCol];
  }
  for (const k of fallbackKeys) {
    if (k in row && row[k] !== '' && row[k] !== null && row[k] !== undefined) {
      return row[k];
    }
  }
  return undefined;
}

/** Extracts a cleanly typed, NaN-free product row preserving Product Name, Description, Barcode, Purchase Cost, Selling Price, Quantity, Supplier & Category WITHOUT fabricating missing fields. */
export function extractMappedProductRow(
  row: Record<string, unknown>,
  mapping?: ImportColumnMapping
): NormalizedProductImportRow {
  const rawName = readMappedValue(row, mapping?.nameEn, ['nameEn', 'ProductName', 'ItemName', 'ProdName', 'PrdName', 'name']);
  const rawDescription = mapping?.description
    ? readMappedValue(row, mapping.description, [])
    : readMappedValue(row, undefined, ['description', 'Description', 'ItemDesc', 'ItemDescription', 'ProductDescription', 'Details', 'Remarks']);
  const rawLocal = readMappedValue(row, mapping?.localName, ['localName', 'ArabicName', 'NameAr']);
  const rawBarcode = readMappedValue(row, mapping?.barcode, ['_resolvedBarcode', 'barcode', 'Barcode', 'BarCode', 'EAN']);
  const rawCode = readMappedValue(row, mapping?.productCode, ['productCode', 'itemCode', 'ItemCode', 'ProductID', 'ProdID', 'SKU', 'Code', 'PrdCode']);
  const rawPurchase = readMappedValue(row, mapping?.purchasePrice, ['purchasePrice', 'LandedCost', 'landedCost', 'cost', 'PurchasePrice', 'PurchaseRate', 'PurRate', 'CostPrice', 'UnitCost']);
  const rawStock = readMappedValue(row, mapping?.stock, ['_resolvedStock', 'TotalQty', 'totalQty', 'QtyInMain', 'qtyInMain', 'stock', 'qty', 'Quantity', 'Qty', 'StockQty', 'OpeningStock', 'ClosingStock', 'ClQty', 'OpQty']);
  const rawStockValue = readMappedValue(row, undefined, ['StockValue', 'stockValue', 'TotalValue', 'totalValue']);
  const rawSelling = readMappedValue(row, mapping?.sellingPrice, ['sellingPrice', 'price', 'SellingPrice', 'SalePrice', 'SalesRate', 'SalRate', 'UnitPrice', 'Rate']);
  const rawMrp = readMappedValue(row, mapping?.mrp, ['mrp', 'MRP', 'PrintPrice', 'ListPrice']);
  const rawBrand = readMappedValue(row, mapping?.brand, ['_resolvedBrandName', 'brand', 'Brand', 'Company']);
  const rawCategory = readMappedValue(row, mapping?.category, ['_resolvedCategoryName', 'category', 'Category', 'CategoryID', 'CategoryName', 'Group', 'ItemGroup', 'CatName']);
  const rawUnit = readMappedValue(row, mapping?.unit, ['UnitMeasure', 'unitMeasure', 'unit', 'Unit', 'UOM']);
  const rawSupplier = readMappedValue(row, mapping?.supplierName, ['_resolvedSupplierName', 'supplierName', 'SupplierName', 'SuppName', 'VendorName', 'Supplier', 'Vendor', 'Distributor']);
  const rawRam = readMappedValue(row, mapping?.ram, ['ram', 'RAM']);
  const rawStorage = readMappedValue(row, mapping?.storage, ['storage', 'Storage', 'Capacity']);
  const rawHistBc = readMappedValue(row, mapping?.historicalBarcodes, ['historicalBarcodes']);
  const rawHistNm = readMappedValue(row, mapping?.historicalNames, ['historicalNames']);

  const nameEn = String(rawName ?? '').trim().slice(0, 140);
  const cleanDesc = String(rawDescription ?? '').trim().slice(0, 400);
  const description = cleanDesc && cleanDesc !== nameEn ? cleanDesc : undefined;
  const localName = String(rawLocal ?? '').trim().slice(0, 140) || undefined;
  const barcode = String(rawBarcode ?? '').trim().slice(0, 64);
  const productCode = String(rawCode ?? '').trim().slice(0, 64);
  const supplierName = String(rawSupplier ?? '').trim().slice(0, 120) || undefined;
  const unit = String(rawUnit ?? '').trim().toUpperCase().slice(0, 20) || undefined;

  let parsedPurchase = parseSafeImportNumber(rawPurchase);
  const parsedSelling = parseSafeImportNumber(rawSelling);
  const parsedMrp = parseSafeImportNumber(rawMrp);
  const parsedStock = parseSafeImportNumber(rawStock);
  const parsedStockValue = parseSafeImportNumber(rawStockValue);
  if ((parsedPurchase === null || parsedPurchase <= 0) && parsedStockValue !== null && parsedStockValue > 0 && parsedStock !== null && parsedStock > 0) {
    parsedPurchase = Number((parsedStockValue / parsedStock).toFixed(2));
  }

  return {
    nameEn,
    description,
    localName,
    barcode,
    productCode,
    purchasePrice: parsedPurchase !== null ? Math.max(0, parsedPurchase) : null,
    sellingPrice: parsedSelling !== null ? Math.max(0, parsedSelling) : null,
    mrp: parsedMrp !== null ? Math.max(0, parsedMrp) : null,
    stock: parsedStock !== null ? Math.max(0, parsedStock) : null,
    brand: String(rawBrand ?? '').trim().slice(0, 60),
    category: String(rawCategory ?? '').trim().slice(0, 80),
    unit,
    supplierName,
    ram: String(rawRam ?? '').trim().slice(0, 30) || undefined,
    storage: String(rawStorage ?? '').trim().slice(0, 40) || undefined,
    historicalBarcodes: String(rawHistBc ?? '')
      .split(/[;,|]/)
      .map((s) => s.trim())
      .filter(Boolean),
    historicalNames: String(rawHistNm ?? '')
      .split(/[;,|]/)
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

/** Extracts a cleanly typed customer/supplier row without NaN balances or oversized fields. */
export function extractMappedPartyRow(
  row: Record<string, unknown>,
  mapping?: ImportColumnMapping
): NormalizedPartyImportRow {
  const rawName = readMappedValue(row, mapping?.partyName, ['name', 'CustomerName', 'SupplierName', 'PartyName', 'AccountName', 'AccName', 'LedName']);
  const rawPhone = readMappedValue(row, mapping?.phone, ['phone', 'Phone', 'Mobile', 'Tel', 'Contact', 'MobileNo']);
  const rawEmail = readMappedValue(row, mapping?.email, ['email', 'Email']);
  const rawAddress = readMappedValue(row, mapping?.address, ['address', 'Address', 'Location']);
  const rawCode = readMappedValue(row, mapping?.partyCode, ['code', 'Code', 'PartyCode', 'AccountCode', 'CustCode', 'SuppCode']);
  const rawBal = readMappedValue(row, mapping?.openingBalance, ['openingBalance', 'OpeningBalance', 'Balance', 'Due', 'OpBal', 'ClBal']);

  const parsedBal = parseSafeImportNumber(rawBal);

  return {
    name: String(rawName ?? '').trim().slice(0, 120),
    phone: String(rawPhone ?? '').trim().slice(0, 50) || '00000000',
    email: String(rawEmail ?? '').trim().slice(0, 160) || undefined,
    address: String(rawAddress ?? '').trim().slice(0, 240) || undefined,
    code: String(rawCode ?? '').trim().slice(0, 40) || undefined,
    openingBalance: parsedBal !== null ? parsedBal : 0,
  };
}

/** Computes a quick pre-import diagnostic summary so Admin can verify Purchase Cost, Quantity, and Price before committing. */
export function computeImportPreviewStats(
  rows: Record<string, unknown>[],
  targetModule: ImportTargetModule,
  mapping: ImportColumnMapping
): {
  totalRows: number;
  validRows: number;
  missingNameRows: number;
  withPurchasePriceCount: number;
  withSellingPriceCount: number;
  totalQuantitySum: number;
} {
  let validRows = 0;
  let missingNameRows = 0;
  let withPurchasePriceCount = 0;
  let withSellingPriceCount = 0;
  let totalQuantitySum = 0;

  const sampleLimit = Math.min(rows.length, 5000);
  for (let i = 0; i < sampleLimit; i++) {
    const r = rows[i];
    if (targetModule === 'customers' || targetModule === 'suppliers') {
      const p = extractMappedPartyRow(r, mapping);
      if (p.name) validRows++;
      else missingNameRows++;
    } else {
      const p = extractMappedProductRow(r, mapping);
      if (p.nameEn) {
        validRows++;
        if (p.purchasePrice !== null && p.purchasePrice > 0) withPurchasePriceCount++;
        if (p.sellingPrice !== null && p.sellingPrice > 0) withSellingPriceCount++;
        if (p.stock !== null && p.stock > 0) totalQuantitySum += p.stock;
      } else {
        missingNameRows++;
      }
    }
  }

  const scale = rows.length > sampleLimit ? rows.length / sampleLimit : 1;
  return {
    totalRows: rows.length,
    validRows: Math.round(validRows * scale),
    missingNameRows: Math.round(missingNameRows * scale),
    withPurchasePriceCount: Math.round(withPurchasePriceCount * scale),
    withSellingPriceCount: Math.round(withSellingPriceCount * scale),
    totalQuantitySum: Math.round(totalQuantitySum * scale * 100) / 100,
  };
}

// ============================================================================
// FULL 20-MODULE MDB TABLE CLASSIFIER & SCHEMA MAPPER
// ============================================================================

const AUXILIARY_TABLE_REGEX =
  /(prevprice|pricehist|price_log|oldprice|proprev|autoprev|temp|tmp_|backup|bak_|_bak|audit|loginlog|syslog|printset|printer|config|setting|report|rpt_|label|barcodeprint|numbering|counter|sequence|version|update)/i;

/** Detects columns for any of the 20 MY ERP SHOP migration modules. */
export function detectModuleColumnMap(columns: string[], mod: ErpMigrationModule): Record<string, string> {
  const out: Record<string, string> = {};
  const setIf = (key: string, val?: string) => {
    if (val) out[key] = val;
  };

  if (mod === 'products' || mod === 'opening_stock') {
    const m = detectImportColumnMapping(columns, mod);
    for (const [k, v] of Object.entries(m)) {
      if (v) out[k] = v;
    }
    return out;
  }
  if (mod === 'customers' || mod === 'suppliers') {
    const m = detectImportColumnMapping(columns, mod);
    for (const [k, v] of Object.entries(m)) {
      if (v) out[k] = v;
    }
    return out;
  }

  // Common fields for branches, employees, inventory, transactions, vouchers, ledgers
  switch (mod) {
    case 'branches':
      setIf('name', findMatchingColumn(columns, ['branchName', 'shopName', 'name', 'storeName', 'locationName'], ['branch', 'shop', 'store', 'name']));
      setIf('code', findMatchingColumn(columns, ['branchCode', 'code', 'storeCode', 'brCode'], ['code']));
      setIf('phone', findMatchingColumn(columns, ['phone', 'mobile', 'tel', 'contact'], ['phone', 'tel']));
      setIf('address', findMatchingColumn(columns, ['address', 'location', 'city'], ['address', 'location']));
      break;
    case 'employees':
      setIf('name', findMatchingColumn(columns, ['empName', 'employeeName', 'staffName', 'userName', 'fullName', 'name'], ['empname', 'staff', 'name']));
      setIf('role', findMatchingColumn(columns, ['role', 'designation', 'position', 'userType'], ['role', 'desig']));
      setIf('phone', findMatchingColumn(columns, ['phone', 'mobile', 'tel', 'contact'], ['phone', 'mobile']));
      setIf('email', findMatchingColumn(columns, ['email', 'emailId'], ['email']));
      setIf('salary', findMatchingColumn(columns, ['salary', 'basicSalary', 'monthlySalary'], ['salary']));
      break;
    case 'product_categories':
      setIf('name', findMatchingColumn(columns, ['categoryName', 'catName', 'groupName', 'grpName', 'name', 'description'], ['cat', 'group', 'name']));
      setIf('code', findMatchingColumn(columns, ['categoryCode', 'catCode', 'groupCode', 'code'], ['code']));
      break;
    case 'mobile_inventory':
      setIf('brand', findMatchingColumn(columns, ['brand', 'make', 'company'], ['brand']));
      setIf('model', findMatchingColumn(columns, ['model', 'modelName', 'itemName', 'productName', 'name'], ['model', 'item', 'name']));
      setIf('imei1', findMatchingColumn(columns, ['imei', 'imei1', 'imeiNo', 'serial', 'serialNo', 'serialNumber'], ['imei', 'serial']));
      setIf('imei2', findMatchingColumn(columns, ['imei2', 'secondImei'], ['imei2']));
      setIf('ram', findMatchingColumn(columns, ['ram', 'memory'], ['ram']));
      setIf('storage', findMatchingColumn(columns, ['storage', 'rom', 'capacity'], ['storage', 'rom']));
      setIf('color', findMatchingColumn(columns, ['color', 'colour'], ['color']));
      setIf('purchasePrice', findMatchingColumn(columns, ['purchasePrice', 'costPrice', 'cost', 'purRate', 'buyPrice'], ['cost', 'purchase', 'purrate']));
      setIf('sellingPrice', findMatchingColumn(columns, ['sellingPrice', 'salePrice', 'salRate', 'price', 'rate'], ['sell', 'sale', 'price']));
      setIf('barcode', findMatchingColumn(columns, ['barcode', 'barCode', 'itemCode'], ['barcode']));
      setIf('status', findMatchingColumn(columns, ['status', 'state', 'sold'], ['status']));
      break;
    case 'watch_inventory':
      setIf('brand', findMatchingColumn(columns, ['brand', 'make', 'company'], ['brand']));
      setIf('model', findMatchingColumn(columns, ['model', 'modelName', 'itemName', 'productName', 'name'], ['model', 'item', 'name']));
      setIf('serialNumber', findMatchingColumn(columns, ['serialNumber', 'serialNo', 'serial', 'caseNo'], ['serial']));
      setIf('purchasePrice', findMatchingColumn(columns, ['purchasePrice', 'costPrice', 'cost', 'purRate'], ['cost', 'purchase']));
      setIf('sellingPrice', findMatchingColumn(columns, ['sellingPrice', 'salePrice', 'salRate', 'price', 'rate'], ['sell', 'sale', 'price']));
      setIf('stock', findMatchingColumn(columns, ['stock', 'qty', 'quantity'], ['stock', 'qty']));
      setIf('barcode', findMatchingColumn(columns, ['barcode', 'barCode', 'itemCode', 'sku'], ['barcode', 'code']));
      break;
    case 'purchases':
    case 'purchase_returns':
      setIf('refNumber', findMatchingColumn(columns, ['invoiceNumber', 'invNo', 'billNo', 'purchaseNo', 'purNo', 'returnNo', 'retNo', 'vchNo', 'refNo', 'docNo'], ['invno', 'billno', 'purno', 'retno', 'vchno', 'ref']));
      setIf('date', findMatchingColumn(columns, ['date', 'invDate', 'billDate', 'purDate', 'purchaseDate', 'returnDate', 'trnDate', 'vchDate'], ['date']));
      setIf('partyName', findMatchingColumn(columns, ['supplierName', 'suppName', 'supName', 'vendorName', 'partyName', 'accountName', 'accName'], ['supp', 'vendor', 'party', 'accname']));
      setIf('itemName', findMatchingColumn(columns, ['itemName', 'productName', 'prodName', 'description', 'particulars'], ['item', 'prod', 'desc', 'partic']));
      setIf('quantity', findMatchingColumn(columns, ['qty', 'quantity', 'pcs', 'units'], ['qty', 'quant']));
      setIf('unitPrice', findMatchingColumn(columns, ['rate', 'unitPrice', 'purRate', 'purchaseRate', 'costPrice', 'price'], ['rate', 'cost', 'price']));
      setIf('totalAmount', findMatchingColumn(columns, ['grandTotal', 'netAmount', 'netAmt', 'totalAmount', 'totalAmt', 'total', 'billAmount', 'amount', 'returnAmount'], ['grandtotal', 'netamt', 'total', 'amount']));
      setIf('paidAmount', findMatchingColumn(columns, ['paidAmount', 'paid', 'cashPaid', 'cashReceived', 'cashReceivedAmount', 'received'], ['paid', 'cashrec']));
      setIf('paymentMethod', findMatchingColumn(columns, ['paymentMethod', 'payMode', 'mode', 'paymentType', 'cashCredit'], ['paymode', 'payment', 'mode']));
      setIf('notes', findMatchingColumn(columns, ['notes', 'remarks', 'narration', 'reason'], ['remark', 'narrat', 'note', 'reason']));
      break;
    case 'sales':
    case 'sales_returns':
      setIf('refNumber', findMatchingColumn(columns, ['invoiceNumber', 'invNo', 'billNo', 'saleNo', 'salNo', 'returnNo', 'retNo', 'vchNo', 'refNo', 'receiptNo'], ['invno', 'billno', 'salno', 'retno', 'vchno', 'ref']));
      setIf('date', findMatchingColumn(columns, ['date', 'invDate', 'billDate', 'saleDate', 'salDate', 'returnDate', 'trnDate', 'vchDate'], ['date']));
      setIf('partyName', findMatchingColumn(columns, ['customerName', 'custName', 'partyName', 'clientName', 'accountName', 'accName'], ['cust', 'client', 'party', 'accname']));
      setIf('itemName', findMatchingColumn(columns, ['itemName', 'productName', 'prodName', 'description', 'particulars'], ['item', 'prod', 'desc', 'partic']));
      setIf('quantity', findMatchingColumn(columns, ['qty', 'quantity', 'pcs', 'units'], ['qty', 'quant']));
      setIf('unitPrice', findMatchingColumn(columns, ['rate', 'unitPrice', 'saleRate', 'salRate', 'sellingPrice', 'price'], ['rate', 'price']));
      setIf('discount', findMatchingColumn(columns, ['discount', 'disc', 'discAmt'], ['disc']));
      setIf('totalAmount', findMatchingColumn(columns, ['grandTotal', 'netAmount', 'netAmt', 'totalAmount', 'totalAmt', 'total', 'billAmount', 'amount', 'totalRefund', 'refundAmount'], ['grandtotal', 'netamt', 'total', 'refund', 'amount']));
      setIf('paidAmount', findMatchingColumn(columns, ['paidAmount', 'paid', 'received', 'cashReceived'], ['paid', 'receiv']));
      setIf('paymentMethod', findMatchingColumn(columns, ['paymentMethod', 'payMode', 'mode', 'paymentType', 'cashCredit'], ['paymode', 'payment', 'mode']));
      setIf('notes', findMatchingColumn(columns, ['notes', 'remarks', 'narration', 'reason'], ['remark', 'narrat', 'note', 'reason']));
      break;
    case 'customer_ledger':
    case 'supplier_ledger':
      setIf('partyName', findMatchingColumn(columns, ['partyName', 'customerName', 'supplierName', 'accountName', 'ledgerName', 'accName', 'ledName', 'name'], ['cust', 'supp', 'party', 'accname', 'ledname', 'name']));
      setIf('date', findMatchingColumn(columns, ['date', 'trnDate', 'vchDate', 'entryDate', 'transDate'], ['date']));
      setIf('refNumber', findMatchingColumn(columns, ['refNo', 'vchNo', 'invNo', 'billNo', 'reference'], ['ref', 'vch', 'inv', 'bill']));
      setIf('debit', findMatchingColumn(columns, ['debit', 'dr', 'drAmt', 'debitAmount'], ['debit', 'dramt']));
      setIf('credit', findMatchingColumn(columns, ['credit', 'cr', 'crAmt', 'creditAmount'], ['credit', 'cramt']));
      setIf('amount', findMatchingColumn(columns, ['amount', 'amt', 'netAmount', 'total'], ['amount', 'amt']));
      setIf('balance', findMatchingColumn(columns, ['balance', 'bal', 'closingBalance', 'runningBalance'], ['bal']));
      setIf('notes', findMatchingColumn(columns, ['narration', 'particulars', 'remarks', 'description', 'notes'], ['narrat', 'partic', 'remark', 'desc', 'note']));
      break;
    case 'cash_transactions':
    case 'bank_transactions':
    case 'expenses':
    case 'payments':
    case 'receipts':
      setIf('date', findMatchingColumn(columns, ['date', 'trnDate', 'vchDate', 'entryDate', 'payDate', 'expDate'], ['date']));
      setIf('refNumber', findMatchingColumn(columns, ['vchNo', 'voucherNo', 'pvNo', 'rvNo', 'refNo', 'receiptNo', 'billNo', 'chequeNo'], ['vch', 'voucher', 'pvno', 'rvno', 'ref', 'receipt']));
      setIf('partyName', findMatchingColumn(columns, ['partyName', 'supplierName', 'customerName', 'accountName', 'accName', 'paidTo', 'receivedFrom', 'payee', 'headName'], ['party', 'supp', 'cust', 'accname', 'payee', 'head']));
      setIf('category', findMatchingColumn(columns, ['category', 'expHead', 'expenseHead', 'accountHead', 'type', 'vchType'], ['cat', 'head', 'type']));
      setIf('cashIn', findMatchingColumn(columns, ['cashIn', 'receipt', 'receiptAmt', 'dr', 'debit', 'inAmount', 'creditIn'], ['cashin', 'receipt', 'debit']));
      setIf('cashOut', findMatchingColumn(columns, ['cashOut', 'payment', 'paymentAmt', 'cr', 'credit', 'outAmount', 'expense'], ['cashout', 'payment', 'credit']));
      setIf('amount', findMatchingColumn(columns, ['amount', 'amt', 'netAmount', 'totalAmount', 'total', 'paidAmount', 'expAmount'], ['amount', 'amt', 'total']));
      setIf('paymentMethod', findMatchingColumn(columns, ['paymentMethod', 'payMode', 'mode', 'bankName', 'account'], ['paymode', 'mode', 'bank']));
      setIf('notes', findMatchingColumn(columns, ['narration', 'particulars', 'description', 'remarks', 'notes', 'beingFor'], ['narrat', 'partic', 'desc', 'remark', 'note']));
      break;
    default:
      break;
  }

  return out;
}

/**
 * Classifies an Access table into one of the 20 MY ERP SHOP modules using BOTH table name
 * and column-signature heuristics. Explicitly demotes auxiliary/price-history tables
 * (such as `ProPrevPrice` from the user's screenshot!) so they are NEVER mis-imported as Products.
 */
export function classifyMdbTable(table: ParsedMdbTable): TableClassificationResult {
  const name = table.name || '';
  const normName = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
  const cols = table.columns || [];
  const normCols = new Set(cols.map(normalizeHeaderKey));

  const hasAnyCol = (keys: string[]) => keys.some((k) => normCols.has(normalizeHeaderKey(k)));
  const hasPartialCol = (subs: string[]) =>
    cols.some((c) => {
      const nc = normalizeHeaderKey(c);
      return subs.some((s) => nc.includes(s));
    });

  // 1. Explicitly detect auxiliary / price-history / temp / print-config tables first
  if (AUXILIARY_TABLE_REGEX.test(name)) {
    return {
      tableName: name,
      module: 'unmapped',
      confidence: 'high',
      reason: 'Auxiliary / price-history / system log table (skipped by default to prevent invalid imports).',
      priorityScore: 5,
      mappedColumns: {},
      unmappedColumns: [...cols],
      isAuxiliary: true,
    };
  }

  const pick = (
    mod: ErpMigrationModule,
    confidence: 'high' | 'medium' | 'low',
    reason: string,
    priorityScore: number
  ): TableClassificationResult => {
    const mappedColumns = detectModuleColumnMap(cols, mod);
    const usedCols = new Set(Object.values(mappedColumns));
    const unmappedColumns = cols.filter((c) => !usedCols.has(c));
    return {
      tableName: name,
      module: mod,
      confidence,
      reason,
      priorityScore,
      mappedColumns,
      unmappedColumns,
      isAuxiliary: false,
    };
  };

  // 2. High-specificity name rules (ordered from most specific to general)
  if (/(saleret|salesret|sal_ret|sreturn|creditnote|cn_master)/i.test(name)) {
    return pick('sales_returns', 'high', 'Matched sales return table name.', 82);
  }
  if (/(purret|purchaseret|pur_ret|preturn|debitnote|dn_master)/i.test(name)) {
    return pick('purchase_returns', 'high', 'Matched purchase return table name.', 80);
  }
  if (/(mobile|imei|handset|phone_stock|device_stock)/i.test(name) || hasPartialCol(['imei'])) {
    return pick('mobile_inventory', 'high', 'Matched mobile / IMEI inventory table.', 94);
  }
  if (/(watch|timepiece|clock)/i.test(name)) {
    return pick('watch_inventory', 'high', 'Matched watch inventory table.', 91);
  }
  if (/(branch|store_master|shop_master|outlet|godown)/i.test(name)) {
    return pick('branches', 'high', 'Matched branch / store master table.', 98);
  }
  if (/(employee|staff|salesman|salesperson|worker|user_master|emp_master)/i.test(name)) {
    return pick('employees', 'high', 'Matched employee / staff master table.', 95);
  }
  if (/(category|itemgroup|prodgroup|progroup|cat_master|grp_master|department)/i.test(name)) {
    return pick('product_categories', 'high', 'Matched product category / group table.', 88);
  }
  if (/(opstock|openstock|opening_stock|openingstock|stock_open|initstock)/i.test(name)) {
    return pick('opening_stock', 'high', 'Matched opening stock table.', 92);
  }
  if (/(custled|customer_led|debtor_led|ar_ledger|receivable)/i.test(name)) {
    return pick('customer_ledger', 'high', 'Matched customer ledger table.', 78);
  }
  if (/(suppled|supplier_led|creditor_led|ap_ledger|payable)/i.test(name)) {
    return pick('supplier_ledger', 'high', 'Matched supplier ledger table.', 78);
  }
  if (/(supplier|vendor|creditor|supp_master|sup_master|party_supp)/i.test(name)) {
    return pick('suppliers', 'high', 'Matched supplier master table.', 96);
  }
  if (/(customer|client|debtor|cust_master|cus_master|party_cust)/i.test(name)) {
    return pick('customers', 'high', 'Matched customer master table.', 97);
  }
  if (/(purchase|pur_master|purmaster|pur_head|pur_inv|grn|buying|stockin)/i.test(name)) {
    return pick('purchases', 'high', 'Matched purchase invoice table.', 86);
  }
  if (/(sales|sale_master|salemaster|sale_head|sale_inv|pos_inv|invoice|billing|billmaster)/i.test(name)) {
    return pick('sales', 'high', 'Matched sales / invoice table.', 87);
  }
  if (/(bankbook|bank_trans|bank_trn|bank_entry|bank_ledger|cheque)/i.test(name)) {
    return pick('bank_transactions', 'high', 'Matched bank transaction table.', 76);
  }
  if (/(expense|exp_master|exp_entry|pettycash|petty_cash|voucher_exp)/i.test(name)) {
    return pick('expenses', 'high', 'Matched expense table.', 75);
  }
  if (/(payment|pay_vch|pv_master|payment_voucher|payvoucher|paid_vch)/i.test(name)) {
    return pick('payments', 'high', 'Matched payment voucher table.', 77);
  }
  if (/(receipt|rec_vch|rv_master|receipt_voucher|collection|received_vch)/i.test(name)) {
    return pick('receipts', 'high', 'Matched receipt / collection table.', 77);
  }
  if (/(cashbook|cash_book|cash_trans|cash_trn|cash_entry|daybook|dailycash)/i.test(name)) {
    return pick('cash_transactions', 'high', 'Matched cashbook / cash transaction table.', 76);
  }
  if (/(product|item_master|itemmaster|prod_master|prodmaster|pro_master|promaster|inventory|stock_master|stockmaster|accessory|accessories|article|sku)/i.test(name)) {
    return pick('products', 'high', 'Matched product / inventory master table.', 100);
  }
  if (/(account|ledger|party|ac_master|accmaster)/i.test(name)) {
    // Distinguish party master vs ledger entries
    if (hasPartialCol(['debit', 'credit', 'vchno', 'trndate', 'narration'])) {
      return pick('customer_ledger', 'medium', 'Account ledger entries detected (review customer vs supplier ledger).', 70);
    }
    return pick('customers', 'medium', 'Account / party master detected (review customer vs supplier).', 85);
  }

  // 3. Column-signature fallback when table name is cryptic (e.g. Tbl01, Data_A)
  const productMap = detectImportColumnMapping(cols, 'products');
  if (productMap.nameEn && (productMap.barcode || productMap.purchasePrice || productMap.sellingPrice || productMap.stock)) {
    return pick('products', 'medium', 'Detected product columns (name + price/cost/barcode/stock).', 90);
  }
  const partyMap = detectImportColumnMapping(cols, 'customers');
  if (partyMap.partyName && (partyMap.phone || partyMap.openingBalance || partyMap.address)) {
    return pick('customers', 'medium', 'Detected customer/party columns (name + phone/balance).', 84);
  }
  if (hasAnyCol(['invNo', 'billNo', 'invoiceNumber']) && hasPartialCol(['total', 'amount', 'net'])) {
    return pick('sales', 'low', 'Detected invoice columns (invoice number + total amount).', 65);
  }

  // Fallback: unmapped
  return {
    tableName: name,
    module: 'unmapped',
    confidence: 'low',
    reason: `No clear MY ERP SHOP module signature matched for "${normName || name}".`,
    priorityScore: 10,
    mappedColumns: {},
    unmappedColumns: [...cols],
    isAuxiliary: false,
  };
}

/**
 * Sorts table names so real master/transaction tables with data come FIRST,
 * and auxiliary/price-history tables (like ProPrevPrice) come LAST.
 */
export function sortTableNamesByBusinessPriority(
  tableNames: string[],
  tables: Record<string, ParsedMdbTable>
): string[] {
  const scored = tableNames.map((name) => {
    const tbl = tables[name];
    const rowCount = tbl?.rows?.length || 0;
    const cls = tbl ? classifyMdbTable(tbl) : null;
    const hasRowsBonus = rowCount > 0 ? 1000 : 0;
    const auxPenalty = cls?.isAuxiliary ? -500 : 0;
    const unmappedPenalty = cls?.module === 'unmapped' ? -200 : 0;
    const score = hasRowsBonus + (cls?.priorityScore || 0) + auxPenalty + unmappedPenalty;
    return { name, score, rowCount };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.rowCount - a.rowCount;
  });
  return scored.map((s) => s.name);
}

export function createEmptyFinancialTotals(): MdbFinancialTotals {
  return {
    purchasesTotal: 0,
    salesTotal: 0,
    salesReturnsTotal: 0,
    purchaseReturnsTotal: 0,
    customerBalanceTotal: 0,
    supplierBalanceTotal: 0,
    cashInTotal: 0,
    cashOutTotal: 0,
    bankInTotal: 0,
    bankOutTotal: 0,
    expensesTotal: 0,
    paymentsTotal: 0,
    receiptsTotal: 0,
    stockQtyTotal: 0,
    openingBalanceTotal: 0,
  };
}

function readCol(row: Record<string, unknown>, colName?: string): unknown {
  if (!colName) return undefined;
  return row[colName];
}

/**
 * Resolves real multi-table relationships inside an Access `.mdb` file using BOTH:
 * 1. Explicit `MSysRelationships` foreign-key metadata (`parseResult.relationships`), AND
 * 2. Safe foreign-key ID joins (`CategoryID -> Categories`, `SupplierID -> Suppliers`, `BrandID -> Brands`,
 *    and child `Barcodes` / `Stock` tables linked by `ProductID` / `ItemID`).
 *
 * Enriches product/stock rows ONLY when a real matching key exists in the related table
 * (NEVER fabricates or guesses missing values). Returns enriched tables + all discovered relationships.
 */
export function resolveMdbRelationships(parseResult: MdbParseResult): {
  enrichedTables: Record<string, ParsedMdbTable>;
  relationships: MdbRelationship[];
  enrichmentNotes: string[];
} {
  const tables = parseResult.tables || {};
  const existingRels: MdbRelationship[] = [...(parseResult.relationships || [])];
  const discoveredRels: MdbRelationship[] = [...existingRels];
  const relSigSet = new Set(
    existingRels.map((r) => `${r.fromTable}.${r.fromColumn}->${r.toTable}.${r.toColumn}`.toLowerCase())
  );
  const enrichmentNotes: string[] = [];

  const addRel = (rel: MdbRelationship) => {
    const sig = `${rel.fromTable}.${rel.fromColumn}->${rel.toTable}.${rel.toColumn}`.toLowerCase();
    if (!relSigSet.has(sig)) {
      relSigSet.add(sig);
      discoveredRels.push(rel);
    }
  };

  // Build lookup tables for Categories, Suppliers, Brands, and Child Barcodes/Stock
  type LookupEntry = {
    tableName: string;
    idCol: string;
    valueCol: string;
    map: Map<string, string>;
  };

  const findIdColumn = (tbl: ParsedMdbTable, preferred: string[]): string | undefined =>
    findMatchingColumn(tbl.columns, [...preferred, ...(tbl.primaryKeys || []), 'id', 'code'], ['id']);

  const findLabelColumn = (tbl: ParsedMdbTable, preferred: string[]): string | undefined =>
    findMatchingColumn(tbl.columns, [...preferred, 'name', 'title', 'description'], ['name']);

  const buildLookup = (
    tablePredicate: (name: string) => boolean,
    idAliases: string[],
    labelAliases: string[]
  ): LookupEntry | null => {
    for (const tName of parseResult.tableNames) {
      if (!tablePredicate(tName)) continue;
      const t = tables[tName];
      if (!t || t.rows.length === 0) continue;
      const idCol = findIdColumn(t, idAliases);
      const valCol = findLabelColumn(t, labelAliases);
      if (!idCol || !valCol || idCol === valCol) continue;
      const map = new Map<string, string>();
      for (const r of t.rows) {
        const k = String(r[idCol] ?? '').trim();
        const v = String(r[valCol] ?? '').trim();
        if (k && v && !map.has(k.toLowerCase())) {
          map.set(k.toLowerCase(), v);
        }
      }
      if (map.size > 0) {
        return { tableName: tName, idCol, valueCol: valCol, map };
      }
    }
    return null;
  };

  const categoryLookup = buildLookup(
    (n) => /(category|categories|itemgroup|prodgroup|progroup|cat_master|grp_master|group)/i.test(n),
    ['categoryId', 'catId', 'groupId', 'grpId', 'id'],
    ['categoryName', 'catName', 'groupName', 'grpName', 'name']
  );
  const supplierLookup = buildLookup(
    (n) => /(supplier|suppliers|vendor|vendors|creditor|supp_master|sup_master|party_supp)/i.test(n),
    ['supplierId', 'suppId', 'supId', 'vendorId', 'partyId', 'id'],
    ['supplierName', 'suppName', 'supName', 'vendorName', 'companyName', 'partyName', 'name']
  );
  const brandLookup = buildLookup(
    (n) => /(brand|brands|make|manufacturer)/i.test(n),
    ['brandId', 'makeId', 'id'],
    ['brandName', 'makeName', 'name']
  );

  // Child Barcodes table lookup: ProductID/ItemID -> Barcode
  let childBarcodeLookup: LookupEntry | null = null;
  for (const tName of parseResult.tableNames) {
    if (!/(barcode|barcodes|itembarcode|prodbarcode)/i.test(tName)) continue;
    const t = tables[tName];
    if (!t || t.rows.length === 0) continue;
    const fkCol = findMatchingColumn(t.columns, ['productId', 'itemId', 'prodId', 'prdId', 'itmId', 'proId'], ['prodid', 'itemid']);
    const bcCol = findMatchingColumn(t.columns, ['barcode', 'barCode', 'ean', 'ean13', 'upc', 'scanCode', 'bCode'], ['barcode', 'ean']);
    if (!fkCol || !bcCol || fkCol === bcCol) continue;
    const map = new Map<string, string>();
    for (const r of t.rows) {
      const k = String(r[fkCol] ?? '').trim();
      const v = String(r[bcCol] ?? '').trim();
      if (k && v && !map.has(k.toLowerCase())) {
        map.set(k.toLowerCase(), v);
      }
    }
    if (map.size > 0) {
      childBarcodeLookup = { tableName: tName, idCol: fkCol, valueCol: bcCol, map };
      break;
    }
  }

  // Enrich tables without mutating original parseResult
  const enrichedTables: Record<string, ParsedMdbTable> = {};

  for (const tName of parseResult.tableNames) {
    const tbl = tables[tName];
    if (!tbl) continue;

    const cls = classifyMdbTable(tbl);
    if (cls.module !== 'products' && cls.module !== 'opening_stock') {
      enrichedTables[tName] = tbl;
      continue;
    }

    const catFkCol = findMatchingColumn(tbl.columns, ['categoryId', 'catId', 'groupId', 'grpId'], ['categoryid', 'catid', 'groupid']);
    const suppFkCol = findMatchingColumn(tbl.columns, ['supplierId', 'suppId', 'supId', 'vendorId'], ['supplierid', 'suppid', 'vendorid']);
    const brandFkCol = findMatchingColumn(tbl.columns, ['brandId', 'makeId'], ['brandid']);
    const prodPkCol = findIdColumn(tbl, ['productId', 'itemId', 'prodId', 'prdId', 'itmId', 'proId']);

    const canResolveCat = Boolean(categoryLookup && catFkCol);
    const canResolveSupp = Boolean(supplierLookup && suppFkCol);
    const canResolveBrand = Boolean(brandLookup && brandFkCol);
    const canResolveChildBc = Boolean(childBarcodeLookup && prodPkCol);

    if (!canResolveCat && !canResolveSupp && !canResolveBrand && !canResolveChildBc) {
      enrichedTables[tName] = tbl;
      continue;
    }

    const extraCols: string[] = [];
    let catMatched = 0;
    let suppMatched = 0;
    let brandMatched = 0;
    let bcMatched = 0;

    const enrichedRows = tbl.rows.map((row) => {
      const next: Record<string, unknown> = { ...row };
      if (canResolveCat && categoryLookup && catFkCol) {
        const fk = String(row[catFkCol] ?? '').trim().toLowerCase();
        const found = fk ? categoryLookup.map.get(fk) : undefined;
        if (found) {
          next._resolvedCategoryName = found;
          catMatched++;
        }
      }
      if (canResolveSupp && supplierLookup && suppFkCol) {
        const fk = String(row[suppFkCol] ?? '').trim().toLowerCase();
        const found = fk ? supplierLookup.map.get(fk) : undefined;
        if (found) {
          next._resolvedSupplierName = found;
          suppMatched++;
        }
      }
      if (canResolveBrand && brandLookup && brandFkCol) {
        const fk = String(row[brandFkCol] ?? '').trim().toLowerCase();
        const found = fk ? brandLookup.map.get(fk) : undefined;
        if (found) {
          next._resolvedBrandName = found;
          brandMatched++;
        }
      }
      if (canResolveChildBc && childBarcodeLookup && prodPkCol) {
        const pk = String(row[prodPkCol] ?? '').trim().toLowerCase();
        const found = pk ? childBarcodeLookup.map.get(pk) : undefined;
        if (found) {
          next._resolvedBarcode = found;
          bcMatched++;
        }
      }
      return next;
    });

    if (catMatched > 0 && categoryLookup && catFkCol) {
      extraCols.push('_resolvedCategoryName');
      addRel({
        name: `${tName}_${categoryLookup.tableName}`,
        fromTable: tName,
        fromColumn: catFkCol,
        toTable: categoryLookup.tableName,
        toColumn: categoryLookup.idCol,
      });
      enrichmentNotes.push(`Resolved ${catMatched} category link(s): ${tName}.${catFkCol} -> ${categoryLookup.tableName}.${categoryLookup.valueCol}`);
    }
    if (suppMatched > 0 && supplierLookup && suppFkCol) {
      extraCols.push('_resolvedSupplierName');
      addRel({
        name: `${tName}_${supplierLookup.tableName}`,
        fromTable: tName,
        fromColumn: suppFkCol,
        toTable: supplierLookup.tableName,
        toColumn: supplierLookup.idCol,
      });
      enrichmentNotes.push(`Resolved ${suppMatched} supplier link(s): ${tName}.${suppFkCol} -> ${supplierLookup.tableName}.${supplierLookup.valueCol}`);
    }
    if (brandMatched > 0 && brandLookup && brandFkCol) {
      extraCols.push('_resolvedBrandName');
      addRel({
        name: `${tName}_${brandLookup.tableName}`,
        fromTable: tName,
        fromColumn: brandFkCol,
        toTable: brandLookup.tableName,
        toColumn: brandLookup.idCol,
      });
      enrichmentNotes.push(`Resolved ${brandMatched} brand link(s): ${tName}.${brandFkCol} -> ${brandLookup.tableName}.${brandLookup.valueCol}`);
    }
    if (bcMatched > 0 && childBarcodeLookup && prodPkCol) {
      extraCols.push('_resolvedBarcode');
      addRel({
        name: `${childBarcodeLookup.tableName}_${tName}`,
        fromTable: childBarcodeLookup.tableName,
        fromColumn: childBarcodeLookup.idCol,
        toTable: tName,
        toColumn: prodPkCol,
      });
      enrichmentNotes.push(`Resolved ${bcMatched} barcode link(s): ${childBarcodeLookup.tableName}.${childBarcodeLookup.valueCol} -> ${tName}.${prodPkCol}`);
    }

    enrichedTables[tName] = {
      ...tbl,
      columns: extraCols.length > 0 ? [...tbl.columns, ...extraCols] : tbl.columns,
      rows: enrichedRows,
    };
  }

  return {
    enrichedTables,
    relationships: discoveredRels,
    enrichmentNotes,
  };
}

/**
 * Builds a complete, read-only pre-import migration preview across ALL tables in an `.mdb` file:
 * - Resolves multi-table relationships (Categories, Suppliers, Brands, Child Barcodes)
 * - Classifies every table into its MY ERP SHOP module (or `unmapped`)
 * - Applies optional manual column mapping overrides and validates mappings before import
 * - Computes valid rows, skipped rows, missing fields count, and estimated duplicates against existing ERP records
 * - Includes real mapped product previews (Product Name, Description, Barcode, Purchase/Sale Price, Qty, Supplier, Category)
 * - Aggregates source financial totals for post-import financial reconciliation
 */
export function buildFullMdbMigrationPreview(
  parseResult: MdbParseResult,
  existingIndex: ExistingErpDuplicateIndex = {},
  moduleOverrides: Record<string, ErpMigrationModule> = {},
  columnMappingOverrides: Record<string, Record<string, string>> = {}
): FullMdbMigrationPreview {
  const { enrichedTables, relationships, enrichmentNotes } = resolveMdbRelationships(parseResult);
  const sourceFinancialTotals = createEmptyFinancialTotals();
  const tablePreviews: FullMdbTablePreview[] = [];
  const mappedModulesSet = new Set<ErpMigrationModule>();
  const unmappedTables: string[] = [];
  let totalValidRows = 0;
  let totalMissingFieldsCount = 0;
  let totalEstimatedDuplicates = 0;
  let hasBlockingMappingErrors = false;

  for (const tableName of parseResult.tableNames) {
    const tbl = enrichedTables[tableName] || parseResult.tables[tableName];
    if (!tbl) continue;

    const classification = classifyMdbTable(tbl);
    const selectedModule = moduleOverrides[tableName] ?? classification.module;
    const autoMapped =
      selectedModule === classification.module
        ? classification.mappedColumns
        : detectModuleColumnMap(tbl.columns, selectedModule);
    const manualOverride = columnMappingOverrides[tableName];
    const mappedColumns: Record<string, string> = manualOverride
      ? Object.fromEntries(
          Object.entries({ ...autoMapped, ...manualOverride }).filter(([, v]) => Boolean(v && v.trim()))
        )
      : autoMapped;
    const usedSet = new Set(Object.values(mappedColumns));
    const unmappedColumns = tbl.columns.filter((c) => !usedSet.has(c) && !c.startsWith('_resolved'));

    const mappingValidation =
      selectedModule === 'products' || selectedModule === 'opening_stock'
        ? validateProductColumnMapping(tbl.columns, mappedColumns as ImportColumnMapping)
        : undefined;

    let validRows = 0;
    let skippedRows = 0;
    let missingFieldsCount = 0;
    let estimatedDuplicates = 0;
    const mappedProductSamples: NormalizedProductImportRow[] = [];
    const contrib: Partial<MdbFinancialTotals> = {};

    const addContrib = (key: keyof MdbFinancialTotals, amt: number) => {
      if (!Number.isFinite(amt) || amt === 0) return;
      contrib[key] = roundMoney2((contrib[key] || 0) + amt);
      sourceFinancialTotals[key] = roundMoney2(sourceFinancialTotals[key] + amt);
    };

    const seenInTable = new Set<string>();

    for (const row of tbl.rows) {
      if (selectedModule === 'unmapped') {
        skippedRows++;
        continue;
      }

      if (selectedModule === 'products' || selectedModule === 'opening_stock') {
        const mapped = extractMappedProductRow(row, mappedColumns as ImportColumnMapping);
        if (!mapped.nameEn) {
          skippedRows++;
          missingFieldsCount++;
          continue;
        }
        validRows++;
        if (
          !mapped.barcode ||
          mapped.purchasePrice === null ||
          mapped.sellingPrice === null ||
          mapped.stock === null
        ) {
          missingFieldsCount++;
        }
        if (mappedProductSamples.length < 15) {
          mappedProductSamples.push(mapped);
        }
        const key = (mapped.barcode || mapped.productCode || mapped.nameEn).toLowerCase();
        if (existingIndex.productKeys?.has(key) || seenInTable.has(key)) {
          estimatedDuplicates++;
        } else {
          seenInTable.add(key);
        }
        if (mapped.stock !== null && mapped.stock > 0) {
          addContrib('stockQtyTotal', mapped.stock);
        }
      } else if (selectedModule === 'customers' || selectedModule === 'suppliers') {
        const mapped = extractMappedPartyRow(row, mappedColumns as ImportColumnMapping);
        if (!mapped.name) {
          skippedRows++;
          continue;
        }
        validRows++;
        const key = mapped.name.toLowerCase();
        const setToCheck = selectedModule === 'suppliers' ? existingIndex.supplierNames : existingIndex.customerNames;
        if (setToCheck?.has(key) || seenInTable.has(key)) {
          estimatedDuplicates++;
        } else {
          seenInTable.add(key);
        }
        if (mapped.openingBalance !== 0) {
          if (selectedModule === 'customers') addContrib('customerBalanceTotal', mapped.openingBalance);
          else addContrib('supplierBalanceTotal', Math.abs(mapped.openingBalance));
          addContrib('openingBalanceTotal', mapped.openingBalance);
        }
      } else if (selectedModule === 'branches') {
        const nm = String(readCol(row, mappedColumns.name) ?? '').trim();
        if (!nm) {
          skippedRows++;
          continue;
        }
        validRows++;
        const key = nm.toLowerCase();
        if (existingIndex.branchNames?.has(key) || seenInTable.has(key)) estimatedDuplicates++;
        else seenInTable.add(key);
      } else if (selectedModule === 'employees') {
        const nm = String(readCol(row, mappedColumns.name) ?? '').trim();
        if (!nm) {
          skippedRows++;
          continue;
        }
        validRows++;
        const key = nm.toLowerCase();
        if (existingIndex.employeeNames?.has(key) || seenInTable.has(key)) estimatedDuplicates++;
        else seenInTable.add(key);
      } else if (selectedModule === 'product_categories') {
        const nm = String(readCol(row, mappedColumns.name) ?? '').trim();
        if (!nm) {
          skippedRows++;
          continue;
        }
        validRows++;
      } else if (selectedModule === 'mobile_inventory') {
        const imei = String(readCol(row, mappedColumns.imei1) ?? '').trim();
        const model = String(readCol(row, mappedColumns.model) ?? '').trim();
        if (!imei && !model) {
          skippedRows++;
          continue;
        }
        validRows++;
        const key = (imei || model).toLowerCase();
        if (existingIndex.mobileImeis?.has(key) || seenInTable.has(key)) estimatedDuplicates++;
        else seenInTable.add(key);
        addContrib('stockQtyTotal', 1);
      } else if (selectedModule === 'watch_inventory') {
        const model = String(readCol(row, mappedColumns.model) ?? '').trim();
        if (!model) {
          skippedRows++;
          continue;
        }
        validRows++;
        const key = (String(readCol(row, mappedColumns.barcode) ?? '').trim() || model).toLowerCase();
        if (existingIndex.watchKeys?.has(key) || seenInTable.has(key)) estimatedDuplicates++;
        else seenInTable.add(key);
        const q = parseSafeImportNumber(readCol(row, mappedColumns.stock)) ?? 1;
        addContrib('stockQtyTotal', Math.max(0, q));
      } else if (selectedModule === 'purchases' || selectedModule === 'purchase_returns') {
        const ref = String(readCol(row, mappedColumns.refNumber) ?? '').trim();
        const total = parseSafeImportNumber(readCol(row, mappedColumns.totalAmount));
        const unit = parseSafeImportNumber(readCol(row, mappedColumns.unitPrice)) ?? 0;
        const qty = parseSafeImportNumber(readCol(row, mappedColumns.quantity)) ?? 1;
        const computedAmt = total !== null ? Math.abs(total) : Math.abs(roundMoney2(unit * qty));
        if (!ref && computedAmt === 0) {
          skippedRows++;
          continue;
        }
        validRows++;
        const key = (ref || `${parseSafeImportDate(readCol(row, mappedColumns.date))}-${computedAmt}`).toLowerCase();
        const setToCheck = selectedModule === 'purchases' ? existingIndex.purchaseRefs : existingIndex.purchaseReturnRefs;
        if (setToCheck?.has(key) || seenInTable.has(key)) estimatedDuplicates++;
        else seenInTable.add(key);
        addContrib(selectedModule === 'purchases' ? 'purchasesTotal' : 'purchaseReturnsTotal', computedAmt);
      } else if (selectedModule === 'sales' || selectedModule === 'sales_returns') {
        const ref = String(readCol(row, mappedColumns.refNumber) ?? '').trim();
        const total = parseSafeImportNumber(readCol(row, mappedColumns.totalAmount));
        const unit = parseSafeImportNumber(readCol(row, mappedColumns.unitPrice)) ?? 0;
        const qty = parseSafeImportNumber(readCol(row, mappedColumns.quantity)) ?? 1;
        const computedAmt = total !== null ? Math.abs(total) : Math.abs(roundMoney2(unit * qty));
        if (!ref && computedAmt === 0) {
          skippedRows++;
          continue;
        }
        validRows++;
        const key = (ref || `${parseSafeImportDate(readCol(row, mappedColumns.date))}-${computedAmt}`).toLowerCase();
        const setToCheck = selectedModule === 'sales' ? existingIndex.saleRefs : existingIndex.saleReturnRefs;
        if (setToCheck?.has(key) || seenInTable.has(key)) estimatedDuplicates++;
        else seenInTable.add(key);
        addContrib(selectedModule === 'sales' ? 'salesTotal' : 'salesReturnsTotal', computedAmt);
      } else if (selectedModule === 'customer_ledger' || selectedModule === 'supplier_ledger') {
        const party = String(readCol(row, mappedColumns.partyName) ?? '').trim();
        const dr = Math.abs(parseSafeImportNumber(readCol(row, mappedColumns.debit)) ?? 0);
        const cr = Math.abs(parseSafeImportNumber(readCol(row, mappedColumns.credit)) ?? 0);
        const amt = Math.abs(parseSafeImportNumber(readCol(row, mappedColumns.amount)) ?? 0);
        const effectiveAmt = dr > 0 || cr > 0 ? Math.abs(dr - cr) || Math.max(dr, cr) : amt;
        if (!party || effectiveAmt === 0) {
          skippedRows++;
          continue;
        }
        validRows++;
        if (selectedModule === 'customer_ledger') addContrib('customerBalanceTotal', dr - cr || amt);
        else addContrib('supplierBalanceTotal', cr - dr || amt);
      } else if (
        selectedModule === 'cash_transactions' ||
        selectedModule === 'bank_transactions' ||
        selectedModule === 'expenses' ||
        selectedModule === 'payments' ||
        selectedModule === 'receipts'
      ) {
        const cIn = Math.abs(parseSafeImportNumber(readCol(row, mappedColumns.cashIn)) ?? 0);
        const cOut = Math.abs(parseSafeImportNumber(readCol(row, mappedColumns.cashOut)) ?? 0);
        const amt = Math.abs(parseSafeImportNumber(readCol(row, mappedColumns.amount)) ?? 0);
        const effectiveAmt = cIn > 0 || cOut > 0 ? cIn + cOut : amt;
        if (effectiveAmt <= 0) {
          skippedRows++;
          continue;
        }
        validRows++;
        const ref = String(readCol(row, mappedColumns.refNumber) ?? '').trim();
        if (ref) {
          const rk = ref.toLowerCase();
          if (existingIndex.voucherRefs?.has(rk) || existingIndex.cashRefs?.has(rk) || seenInTable.has(rk)) {
            estimatedDuplicates++;
          } else {
            seenInTable.add(rk);
          }
        }
        if (selectedModule === 'cash_transactions') {
          if (cIn > 0 || (cOut === 0 && amt > 0)) addContrib('cashInTotal', cIn || amt);
          if (cOut > 0) addContrib('cashOutTotal', cOut);
        } else if (selectedModule === 'bank_transactions') {
          if (cIn > 0 || (cOut === 0 && amt > 0)) addContrib('bankInTotal', cIn || amt);
          if (cOut > 0) addContrib('bankOutTotal', cOut);
        } else if (selectedModule === 'expenses') {
          addContrib('expensesTotal', effectiveAmt);
          addContrib('cashOutTotal', effectiveAmt);
        } else if (selectedModule === 'payments') {
          addContrib('paymentsTotal', effectiveAmt);
          addContrib('cashOutTotal', effectiveAmt);
        } else if (selectedModule === 'receipts') {
          addContrib('receiptsTotal', effectiveAmt);
          addContrib('cashInTotal', effectiveAmt);
        }
      }
    }

    if (selectedModule === 'unmapped') {
      unmappedTables.push(tableName);
    } else if (validRows > 0) {
      mappedModulesSet.add(selectedModule);
    }

    totalValidRows += validRows;
    totalMissingFieldsCount += missingFieldsCount;
    totalEstimatedDuplicates += estimatedDuplicates;
    const tableEnabled = selectedModule !== 'unmapped' && validRows > 0;
    if (tableEnabled && mappingValidation && !mappingValidation.valid) {
      hasBlockingMappingErrors = true;
    }

    tablePreviews.push({
      tableName,
      detectedModule: classification.module,
      selectedModule,
      enabled: tableEnabled,
      confidence: classification.confidence,
      reason: classification.reason,
      isAuxiliary: classification.isAuxiliary,
      totalRows: tbl.rows.length,
      validRows,
      skippedRows,
      missingFieldsCount,
      estimatedDuplicates,
      mappedColumns,
      unmappedColumns,
      mappingValidation,
      primaryKeys: tbl.primaryKeys || [],
      columnDefs: tbl.columnDefs || [],
      sampleRows: tbl.rows.slice(0, 5),
      mappedProductSamples: mappedProductSamples.length > 0 ? mappedProductSamples : undefined,
      financialContribution: contrib,
    });
  }

  return {
    fileName: parseResult.fileName,
    fileSizeBytes: parseResult.fileSizeBytes,
    formatLabel: parseResult.formatLabel,
    engine: parseResult.engine || 'browser-mdb-reader',
    totalTables: parseResult.tableNames.length + Object.keys(parseResult.tableErrors || {}).length,
    parsedTablesCount: parseResult.tableNames.length,
    failedTablesCount: Object.keys(parseResult.tableErrors || {}).length,
    totalRowsAllTables: parseResult.totalRowsAllTables,
    totalValidRows,
    totalMissingFieldsCount,
    totalEstimatedDuplicates,
    hasBlockingMappingErrors,
    mappedModules: Array.from(mappedModulesSet),
    unmappedTables,
    tablePreviews,
    relationships,
    enrichmentNotes,
    sourceFinancialTotals,
  };
}

const VALIDATION_METRIC_LABELS: [keyof MdbFinancialTotals, string][] = [
  ['purchasesTotal', 'Total Purchases'],
  ['salesTotal', 'Total Sales'],
  ['salesReturnsTotal', 'Total Sales Returns'],
  ['purchaseReturnsTotal', 'Total Purchase Returns'],
  ['customerBalanceTotal', 'Total Customer Balances'],
  ['supplierBalanceTotal', 'Total Supplier Balances'],
  ['cashInTotal', 'Total Cash In'],
  ['cashOutTotal', 'Total Cash Out'],
  ['bankInTotal', 'Total Bank In'],
  ['bankOutTotal', 'Total Bank Out'],
  ['expensesTotal', 'Total Expenses'],
  ['paymentsTotal', 'Total Payments'],
  ['receiptsTotal', 'Total Receipts'],
  ['stockQtyTotal', 'Total Inventory Stock Qty'],
  ['openingBalanceTotal', 'Total Opening Balances'],
];

/**
 * Compares source `.mdb` expected totals against actual pre/post ERP store deltas
 * so Admin can verify 100% financial integrity immediately after migration.
 */
export function computePostImportFinancialValidation(params: {
  batchId: string;
  branchId: string;
  preview: FullMdbMigrationPreview;
  beforeSnapshot: ErpFinancialSnapshot;
  afterSnapshot: ErpFinancialSnapshot;
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  duplicateCount?: number;
  failedCount: number;
  failedRecords?: MdbImportFailedRecord[];
  migratedModules: string[];
  warnings?: string[];
  expectedImportedTotals?: Partial<MdbFinancialTotals>;
}): PostImportValidationReport {
  const {
    batchId,
    branchId,
    preview,
    beforeSnapshot,
    afterSnapshot,
    importedCount,
    updatedCount,
    skippedCount,
    duplicateCount = 0,
    failedCount,
    failedRecords = [],
    migratedModules,
    warnings = [],
    expectedImportedTotals,
  } = params;

  const metrics: FinancialValidationMetric[] = [];
  let hasDiscrepancy = false;

  for (const [key, label] of VALIDATION_METRIC_LABELS) {
    const sourceTotal = roundMoney2(
      expectedImportedTotals && typeof expectedImportedTotals[key] === 'number'
        ? (expectedImportedTotals[key] as number)
        : preview.sourceFinancialTotals[key] || 0
    );
    const beforeErpTotal = roundMoney2(beforeSnapshot[key] || 0);
    const afterErpTotal = roundMoney2(afterSnapshot[key] || 0);
    const actualDelta = roundMoney2(afterErpTotal - beforeErpTotal);
    const discrepancy = roundMoney2(actualDelta - sourceTotal);
    const matched = Math.abs(discrepancy) <= 0.05;
    if (!matched && (sourceTotal !== 0 || actualDelta !== 0)) {
      hasDiscrepancy = true;
    }
    if (sourceTotal !== 0 || actualDelta !== 0 || beforeErpTotal !== 0) {
      metrics.push({
        key,
        label,
        sourceTotal,
        beforeErpTotal,
        afterErpTotal,
        actualDelta,
        discrepancy,
        matched,
      });
    }
  }

  const unmappedColumnsByTable: Record<string, string[]> = {};
  for (const tp of preview.tablePreviews) {
    if (tp.enabled && tp.unmappedColumns.length > 0) {
      unmappedColumnsByTable[tp.tableName] = tp.unmappedColumns;
    }
  }

  return {
    reportId: `migrep-${batchId.replace(/[^a-zA-Z0-9_-]/g, '')}`,
    batchId,
    timestamp: new Date().toISOString(),
    sourceFileName: preview.fileName,
    branchId,
    engine: preview.engine,
    importedCount,
    updatedCount,
    skippedCount,
    duplicateCount,
    failedCount,
    failedRecords,
    migratedModules,
    unmappedTables: preview.unmappedTables,
    unmappedColumnsByTable,
    metrics,
    hasDiscrepancy,
    warnings,
  };
}

/** Downloads post-import validation & audit report as JSON or CSV. */
export function downloadMigrationReport(report: PostImportValidationReport, format: 'json' | 'csv'): void {
  const safeBase = report.sourceFileName.replace(/\.(mdb|accdb|json|xlsx|csv)$/i, '').replace(/[^a-zA-Z0-9_-]+/g, '_') || 'mdb_migration';
  let content: string;
  let mime: string;
  let ext: string;

  if (format === 'json') {
    content = JSON.stringify(report, null, 2);
    mime = 'application/json;charset=utf-8';
    ext = 'json';
  } else {
    const csvEscape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['Metric', 'Source MDB Total', 'Before ERP Total', 'After ERP Total', 'Actual Delta', 'Discrepancy', 'Status'].map(csvEscape).join(','),
      ...report.metrics.map((m) =>
        [
          m.label,
          m.sourceTotal.toFixed(2),
          m.beforeErpTotal.toFixed(2),
          m.afterErpTotal.toFixed(2),
          m.actualDelta.toFixed(2),
          m.discrepancy.toFixed(2),
          m.matched ? 'MATCHED' : 'DISCREPANCY',
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];
    content = lines.join('\r\n');
    mime = 'text/csv;charset=utf-8';
    ext = 'csv';
  }

  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeBase}_reconciliation_report.${ext}`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Optionally persists migration report to local Express server (.erp-data/migration-reports). */
export async function saveMigrationReportToServer(
  report: PostImportValidationReport,
  authToken?: string | null,
  role?: string
): Promise<boolean> {
  if (typeof fetch === 'undefined' || !authToken) return false;
  try {
    const resp = await fetch('/api/migration/save-report', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
        ...(role ? { 'x-erp-role': role } : {}),
      },
      body: JSON.stringify(report),
    });
    return resp.ok;
  } catch {
    return false;
  }
}
