/**
 * MY ERP SHOP — Unified Backup & Restore Center Service
 *
 * Supports:
 * 1. Restore from Protected Daily Excel Backup (.xlsx) — reconstructs full relational ERP DB
 *    (including re-attaching SALES_ITEMS -> sales.items & PURCHASE_ITEMS -> purchases.items)
 * 2. Restore from ZIP Backup (.zip) — extracts inner .json or .xlsx backup safely
 * 3. Restore from Local JSON Backup (.json) — supports both exportFullDatabase & offlineDb schemas
 * 4. Restore from Offline Database / Silent Auto-Backup Vault
 * 5. Pre-Restore Verification, Preview (branches, duplicates, new records, SHA-256)
 * 6. Mandatory Pre-Restore Safety Backup + Atomic Rollback on failure
 * 7. Persistent Restore History log
 */

import * as XLSX from 'xlsx';
import { erpStore } from './erpStore';
import { UserRole } from '../types/erp';
import {
  computeSha256Hex,
  runAutomaticDailyExcelBackup,
  verifyExcelBackupBytes, readFullDataFromWorkbook,
} from './dailyExcelBackupService';
import {
  loadLatestSilentLocalAutoBackup,
  saveSilentLocalAutoBackup,
} from './localFolderBackup';
import { loadBestValidOfflineSnapshot } from './offlineDb';

export const RESTORE_HISTORY_STORAGE_KEY = 'my_erp_restore_history_v1';
const MAX_RESTORE_HISTORY = 100;

export type RestoreSourceType = 'excel' | 'zip' | 'local_json' | 'offline_db' | 'cloud';

export interface RestorePreviewSummary {
  valid: boolean;
  sourceType: RestoreSourceType;
  fileName: string;
  sha256: string;
  error?: string;
  warnings: string[];
  totalIncomingRecords: number;
  newRecordsCount: number;
  duplicateRecordsCount: number;
  branches: Array<{ id: string; name: string }>;
  counts: {
    branches: number;
    employees: number;
    mobiles: number;
    watches: number;
    accessories: number;
    purchases: number;
    sales: number;
    parties: number;
    cashClosing: number;
    cashbook: number;
    repairs: number;
    other: number;
  };
  normalizedJsonPayload?: string;
}

export interface RestoreHistoryEntry {
  id: string;
  timestamp: string;
  sourceType: RestoreSourceType;
  fileName: string;
  operator: string;
  restoredRecords: number;
  branchesRestored: number;
  preRestoreBackupSaved: boolean;
  sha256: string;
  status: 'success' | 'failed' | 'rolled_back';
  errorMessage?: string;
}

export function getRestoreHistory(): RestoreHistoryEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(RESTORE_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendRestoreHistory(entry: RestoreHistoryEntry): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const prev = getRestoreHistory();
    localStorage.setItem(
      RESTORE_HISTORY_STORAGE_KEY,
      JSON.stringify([entry, ...prev].slice(0, MAX_RESTORE_HISTORY))
    );
  } catch {
    // ignore
  }
}

function parseMaybeJson(val: unknown): unknown {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

function cleanSheetRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === '' || v === undefined) continue;
    out[k] = parseMaybeJson(v);
  }
  return out;
}

function readSheetRows(wb: XLSX.WorkBook, sheetName: string): Record<string, unknown>[] {
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws);
  return raw
    .map(cleanSheetRow)
    .filter((r) => Object.keys(r).length > 0);
}

/**
 * Reconstruct a full canonical ERP database JSON payload from a verified Daily Excel Backup (.xlsx).
 * Sheet protection / read-only locks do NOT prevent authorized ERP restore.
 */
export async function parseAndPreviewExcelBackup(
  bytes: Uint8Array,
  fileName: string
): Promise<RestorePreviewSummary> {
  const sha256 = await computeSha256Hex(bytes);
  const verification = await verifyExcelBackupBytes(bytes);

  if (!verification.valid) {
    return {
      valid: false,
      sourceType: 'excel',
      fileName,
      sha256,
      error: verification.reason || 'Invalid or corrupt Excel backup file.',
      warnings: [],
      totalIncomingRecords: 0,
      newRecordsCount: 0,
      duplicateRecordsCount: 0,
      branches: [],
      counts: {
        branches: 0, employees: 0, mobiles: 0, watches: 0, accessories: 0,
        purchases: 0, sales: 0, parties: 0, cashClosing: 0, cashbook: 0, repairs: 0, other: 0,
      },
    };
  }

  const wb = XLSX.read(bytes, { type: 'array' });

  try {
    const fullJson = await readFullDataFromWorkbook(wb);
    if (fullJson) return buildRestorePreviewFromJson(fullJson, 'excel', fileName, sha256);
  } catch (err) {
    const failed = await buildRestorePreviewFromJson('{}', 'excel', fileName, sha256);
    return { ...failed, error: err instanceof Error ? err.message : 'Damaged backup file.' };
  }

  const branches = readSheetRows(wb, 'BRANCHES');
  const employees = readSheetRows(wb, 'EMPLOYEES');
  const mobilePhones = readSheetRows(wb, 'MOBILE_STOCK');
  const watches = readSheetRows(wb, 'WATCHES');
  const accessories = readSheetRows(wb, 'ACCESSORIES');
  const noStockServices = readSheetRows(wb, 'NO_STOCK_SERVICES');
  const stockBatches = readSheetRows(wb, 'STOCK_BATCHES');

  // Re-attach relational PURCHASE_ITEMS into purchases[].items
  const purchaseItemsByPurchaseId = new Map<string, Record<string, unknown>[]>();
  for (const pi of readSheetRows(wb, 'PURCHASE_ITEMS')) {
    const pid = String(pi.purchaseId || '').trim();
    if (!pid) continue;
    const list = purchaseItemsByPurchaseId.get(pid) || [];
    list.push({
      itemId: pi.itemId || '',
      nameEn: pi.nameEn || '',
      barcode: pi.barcode || '',
      imei: pi.imei || undefined,
      quantity: Number(pi.quantity || 1),
      unitPrice: Number(pi.unitPrice || 0),
      sellingPrice: Number(pi.sellingPrice || 0),
      discount: 0,
      total: Number(pi.total || 0),
    });
    purchaseItemsByPurchaseId.set(pid, list);
  }
  const purchases = readSheetRows(wb, 'PURCHASES').map((p) => {
    const pid = String(p.id || '').trim();
    return {
      ...p,
      items: purchaseItemsByPurchaseId.get(pid) || (Array.isArray(p.items) ? p.items : []),
    };
  });

  // Re-attach relational SALES_ITEMS into sales[].items
  const saleItemsBySaleId = new Map<string, Record<string, unknown>[]>();
  for (const si of readSheetRows(wb, 'SALES_ITEMS')) {
    const sid = String(si.saleId || '').trim();
    if (!sid) continue;
    const list = saleItemsBySaleId.get(sid) || [];
    list.push({
      itemId: si.itemId || '',
      nameEn: si.nameEn || '',
      barcode: si.barcode || '',
      imei: si.imei || undefined,
      quantity: Number(si.quantity || 1),
      unitPrice: Number(si.unitPrice || 0),
      purchaseCost: Number(si.purchaseCost || 0),
      discount: 0,
      total: Number(si.total || 0),
    });
    saleItemsBySaleId.set(sid, list);
  }
  const sales = readSheetRows(wb, 'SALES').map((s) => {
    const sid = String(s.id || '').trim();
    return {
      ...s,
      items: saleItemsBySaleId.get(sid) || (Array.isArray(s.items) ? s.items : []),
    };
  });

  const salesReturns = readSheetRows(wb, 'SALES_RETURNS');
  const purchaseReturns = readSheetRows(wb, 'PURCHASE_RETURNS');

  // Merge CUSTOMERS + SUPPLIERS back into deduplicated parties[]
  const partyMap = new Map<string, Record<string, unknown>>();
  for (const p of [...readSheetRows(wb, 'CUSTOMERS'), ...readSheetRows(wb, 'SUPPLIERS')]) {
    const id = String(p.id || '').trim();
    if (id) partyMap.set(id, p);
  }
  const parties = Array.from(partyMap.values());

  const paymentVouchers = readSheetRows(wb, 'PAYMENTS');
  const dailyCashRecords = readSheetRows(wb, 'CASH_CLOSING');
  const cashbook = readSheetRows(wb, 'CASH_TRANSACTIONS');
  const serviceJobs = readSheetRows(wb, 'MOBILE_REPAIRS');
  const warrantyDiaryEntries = readSheetRows(wb, 'WARRANTY_RECORDS');
  const warrantyDiaryContacts = readSheetRows(wb, 'WARRANTY_CONTACTS');
  const warrantyTickets = readSheetRows(wb, 'WARRANTY_TICKETS');
  const warrantyCollectionTasks = readSheetRows(wb, 'WARRANTY_TASKS');
  const driverCollections = readSheetRows(wb, 'DRIVER_COLLECTIONS');
  const driverCollectionTasks = readSheetRows(wb, 'DRIVER_TASKS');
  const branchCashCollections = readSheetRows(wb, 'BRANCH_CASH_COLLECTIONS');
  const dailyCashVouchers = readSheetRows(wb, 'DAILY_CASH_VOUCHERS');
  const shopMoneyAccessRecords = readSheetRows(wb, 'SHOP_MONEY_EXCESS');
  const stockCheckSessions = readSheetRows(wb, 'STOCK_VERIFICATION');
  const stockShortageBills = readSheetRows(wb, 'STOCK_SHORTAGE_BILLS');
  const barcodeRegistry = readSheetRows(wb, 'BARCODE_REGISTRY');
  const partyTransactions = readSheetRows(wb, 'PARTY_TRANSACTIONS');
  const heldInvoices = readSheetRows(wb, 'HELD_INVOICES');
  const storeAccounts = readSheetRows(wb, 'STORE_ACCOUNTS');
  const storePayments = readSheetRows(wb, 'STORE_PAYMENTS');
  const storePurchaseBills = readSheetRows(wb, 'STORE_PURCHASE_BILLS');
  const storeSettlements = readSheetRows(wb, 'STORE_SETTLEMENTS');
  const attendanceRecords = readSheetRows(wb, 'ATTENDANCE');
  const advanceLoans = readSheetRows(wb, 'ADVANCES');
  const salaryPayments = readSheetRows(wb, 'SALARIES');
  const documents = readSheetRows(wb, 'DOCUMENTS');
  const rechargeEntries = readSheetRows(wb, 'RECHARGE_RECORDS');
  const rechargeRegisterEntries = readSheetRows(wb, 'RECHARGE_REGISTER');
  const stockAdjustments = readSheetRows(wb, 'STOCK_ADJUSTMENTS');

  const settingsRows = readSheetRows(wb, 'IMPORTANT_SETTINGS');
  const settings: Record<string, unknown> = {};
  for (const row of settingsRows) {
    if (row.settingKey) {
      settings[String(row.settingKey)] = row.settingValue;
    }
  }

  const reconstructedJson = JSON.stringify({
    restoredFrom: 'excel',
    sourceFileName: fileName,
    database: {
      branches,
      settings: Object.keys(settings).length > 0 ? settings : undefined,
      employees,
      mobilePhones,
      watches,
      accessories,
      noStockServices,
      stockBatches,
      purchases,
      sales,
      heldInvoices,
      salesReturns,
      purchaseReturns,
      parties,
      partyTransactions,
      paymentVouchers,
      dailyCashRecords,
      cashbook,
      serviceJobs,
      warrantyDiaryEntries,
      warrantyDiaryContacts,
      warrantyTickets,
      warrantyCollectionTasks,
      driverCollections,
      driverCollectionTasks,
      branchCashCollections,
      dailyCashVouchers,
      shopMoneyAccessRecords,
      stockCheckSessions,
      stockShortageBills,
      barcodeRegistry,
      storeAccounts,
      storePayments,
      storePurchaseBills,
      storeSettlements,
      attendanceRecords,
      advanceLoans,
      salaryPayments,
      documents,
      rechargeBackup:
        rechargeEntries.length > 0 || rechargeRegisterEntries.length > 0
          ? {
              transactions: rechargeEntries,
              registerEntries: rechargeRegisterEntries,
            }
          : undefined,
      stockAdjustments,
    },
  });

  return buildRestorePreviewFromJson(reconstructedJson, 'excel', fileName, sha256);
}

/**
 * Extract and preview a .zip backup archive containing either a .json ERP backup or .xlsx ERP backup.
 * Supports standard uncompressed (method 0) and deflate-compressed (method 8) ZIP entries.
 */
export async function parseAndPreviewZipBackup(
  bytes: Uint8Array,
  fileName: string
): Promise<RestorePreviewSummary> {
  const sha256 = await computeSha256Hex(bytes);
  // Check ZIP signature PK\x03\x04
  if (bytes.length < 30 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    return {
      valid: false,
      sourceType: 'zip',
      fileName,
      sha256,
      error: 'Invalid ZIP archive header.',
      warnings: [],
      totalIncomingRecords: 0,
      newRecordsCount: 0,
      duplicateRecordsCount: 0,
      branches: [],
      counts: {
        branches: 0, employees: 0, mobiles: 0, watches: 0, accessories: 0,
        purchases: 0, sales: 0, parties: 0, cashClosing: 0, cashbook: 0, repairs: 0, other: 0,
      },
    };
  }

  // First check if the .zip is actually a valid .xlsx workbook directly
  const xlsxCheck = await verifyExcelBackupBytes(bytes);
  if (xlsxCheck.valid) {
    const preview = await parseAndPreviewExcelBackup(bytes, fileName);
    return { ...preview, sourceType: 'zip' };
  }

  // Parse ZIP entries using lightweight ZIP local-file-header scanner
  const entries = await extractZipEntries(bytes);
  const jsonEntry = entries.find((e) => e.name.toLowerCase().endsWith('.json'));
  if (jsonEntry) {
    const text = new TextDecoder('utf-8').decode(jsonEntry.data);
    return buildRestorePreviewFromJson(text, 'zip', `${fileName} → ${jsonEntry.name}`, sha256);
  }
  const xlsxEntry = entries.find((e) => e.name.toLowerCase().endsWith('.xlsx'));
  if (xlsxEntry) {
    const preview = await parseAndPreviewExcelBackup(xlsxEntry.data, `${fileName} → ${xlsxEntry.name}`);
    return { ...preview, sourceType: 'zip', sha256 };
  }

  return {
    valid: false,
    sourceType: 'zip',
    fileName,
    sha256,
    error: 'ZIP archive does not contain a valid ERP .json or .xlsx backup file.',
    warnings: [],
    totalIncomingRecords: 0,
    newRecordsCount: 0,
    duplicateRecordsCount: 0,
    branches: [],
    counts: {
      branches: 0, employees: 0, mobiles: 0, watches: 0, accessories: 0,
      purchases: 0, sales: 0, parties: 0, cashClosing: 0, cashbook: 0, repairs: 0, other: 0,
    },
  };
}

async function extractZipEntries(bytes: Uint8Array): Promise<Array<{ name: string; data: Uint8Array }>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const results: Array<{ name: string; data: Uint8Array }> = [];
  let offset = 0;

  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const method = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const fileNameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const name = new TextDecoder('utf-8').decode(bytes.subarray(nameStart, nameStart + fileNameLen));
    const dataStart = nameStart + fileNameLen + extraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    if (!name.endsWith('/') && compressedSize > 0) {
      if (method === 0) {
        results.push({ name, data: rawSlice });
      } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        try {
          const ds = new DecompressionStream('deflate-raw');
          const writer = ds.writable.getWriter();
          void writer.write(rawSlice as unknown as BufferSource);
          void writer.close();
          const outBuf = await new Response(ds.readable).arrayBuffer();
          results.push({ name, data: new Uint8Array(outBuf) });
        } catch {
          // Skip unreadable entry
        }
      }
    }
    offset = dataStart + compressedSize;
  }
  return results;
}

/**
 * Parse & build a complete Restore Preview from any ERP JSON backup or Offline DB Snapshot.
 */
export async function buildRestorePreviewFromJson(
  jsonText: string,
  sourceType: RestoreSourceType,
  fileName: string,
  precomputedSha256?: string
): Promise<RestorePreviewSummary> {
  const sha256 = precomputedSha256 || (await computeSha256Hex(jsonText));
  const emptyCounts = {
    branches: 0, employees: 0, mobiles: 0, watches: 0, accessories: 0,
    purchases: 0, sales: 0, parties: 0, cashClosing: 0, cashbook: 0, repairs: 0, other: 0,
  };

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      valid: false,
      sourceType,
      fileName,
      sha256,
      error: `Invalid JSON backup: ${err instanceof Error ? err.message : 'parse error'}`,
      warnings: [],
      totalIncomingRecords: 0,
      newRecordsCount: 0,
      duplicateRecordsCount: 0,
      branches: [],
      counts: emptyCounts,
    };
  }

  const root = (parsed?.database || parsed?.data || parsed?.snapshot || parsed) as Record<string, unknown>;
  if (!root || typeof root !== 'object') {
    return {
      valid: false,
      sourceType,
      fileName,
      sha256,
      error: 'Missing ERP database structure in backup file.',
      warnings: [],
      totalIncomingRecords: 0,
      newRecordsCount: 0,
      duplicateRecordsCount: 0,
      branches: [],
      counts: emptyCounts,
    };
  }

  const arr = (key: string, altKey?: string): Array<Record<string, unknown>> => {
    const primary = root[key];
    if (Array.isArray(primary)) return primary as Array<Record<string, unknown>>;
    if (altKey && Array.isArray(root[altKey])) return root[altKey] as Array<Record<string, unknown>>;
    return [];
  };

  const branches = arr('branches');
  const employees = arr('employees', 'users');
  const mobiles = arr('mobilePhones', 'mobileInventory');
  const watches = arr('watches', 'watchInventory');
  const accessories = arr('accessories', 'accessoryInventory');
  const purchases = arr('purchases');
  const sales = arr('sales');
  const parties = arr('parties');
  const cashClosing = arr('dailyCashRecords');
  const cashbook = arr('cashbook');
  const repairs = arr('serviceJobs');
  const rechargeBackup =
    root.rechargeBackup && typeof root.rechargeBackup === 'object'
      ? (root.rechargeBackup as Record<string, unknown>)
      : null;
  const rechargeArr = (k: string): Array<Record<string, unknown>> =>
    rechargeBackup && Array.isArray(rechargeBackup[k])
      ? (rechargeBackup[k] as Array<Record<string, unknown>>)
      : [];

  const otherCollections = [
    ...arr('noStockServices'),
    ...arr('stockBatches'),
    ...arr('salesReturns'),
    ...arr('purchaseReturns'),
    ...arr('paymentVouchers'),
    ...arr('stockAdjustments'),
    ...arr('warrantyDiaryEntries'),
    ...arr('warrantyDiaryContacts'),
    ...arr('warrantyTickets'),
    ...arr('warrantyCollectionTasks'),
    ...arr('driverCollections'),
    ...arr('driverCollectionTasks'),
    ...arr('branchCashCollections'),
    ...arr('dailyCashVouchers'),
    ...arr('shopMoneyAccessRecords'),
    ...arr('stockCheckSessions'),
    ...arr('stockShortageBills'),
    ...arr('barcodeRegistry'),
    ...arr('partyTransactions'),
    ...arr('heldInvoices'),
    ...arr('storeAccounts'),
    ...arr('storePayments'),
    ...arr('storePurchaseBills'),
    ...arr('storeSettlements'),
    ...arr('documents'),
    ...arr('expenseProducts'),
    ...arr('expenseOutRecords'),
    ...arr('atmTransactions', 'atmCardTransactions'),
    ...arr('rechargeEntries', 'rechargeTransactions'),
    ...rechargeArr('operators'),
    ...rechargeArr('transactions'),
    ...rechargeArr('topups'),
    ...rechargeArr('dailyLedgers'),
    ...rechargeArr('dayClosings'),
    ...rechargeArr('monthClosings'),
    ...rechargeArr('registerLines'),
    ...rechargeArr('registerEntries'),
    ...arr('attendanceRecords', 'attendance'),
    ...arr('advanceLoans', 'advances'),
    ...arr('salaryPayments', 'salaries'),
  ];

  const allIncoming = [
    ...branches, ...employees, ...mobiles, ...watches, ...accessories,
    ...purchases, ...sales, ...parties, ...cashClosing, ...cashbook, ...repairs,
    ...otherCollections,
  ];

  const existingIds = new Set<string>([
    ...erpStore.branches.map((x) => x.id),
    ...erpStore.employees.map((x) => x.id),
    ...erpStore.mobilePhones.map((x) => x.id),
    ...erpStore.watches.map((x) => x.id),
    ...erpStore.accessories.map((x) => x.id),
    ...erpStore.purchases.map((x) => x.id),
    ...erpStore.sales.map((x) => x.id),
    ...erpStore.parties.map((x) => x.id),
    ...erpStore.dailyCashRecords.map((x) => x.id),
    ...erpStore.cashbook.map((x) => x.id),
    ...erpStore.serviceJobs.map((x) => x.id),
  ]);

  let duplicateRecordsCount = 0;
  let newRecordsCount = 0;
  for (const rec of allIncoming) {
    const id = String(rec?.id || '').trim();
    if (!id) continue;
    if (existingIds.has(id)) duplicateRecordsCount += 1;
    else newRecordsCount += 1;
  }

  const branchSummaries = branches.map((b) => ({
    id: String(b.id || ''),
    name: String(b.name || b.branchName || b.id || ''),
  }));

  const warnings: string[] = [];
  if (allIncoming.length === 0) {
    return {
      valid: false,
      sourceType,
      fileName,
      sha256,
      error: 'Backup contains 0 ERP records — restore blocked to protect existing data.',
      warnings,
      totalIncomingRecords: 0,
      newRecordsCount: 0,
      duplicateRecordsCount: 0,
      branches: branchSummaries,
      counts: emptyCounts,
    };
  }
  if (duplicateRecordsCount > 0) {
    warnings.push(`${duplicateRecordsCount} existing record IDs will be safely merged without creating duplicates.`);
  }

  return {
    valid: true,
    sourceType,
    fileName,
    sha256,
    warnings,
    totalIncomingRecords: allIncoming.length,
    newRecordsCount,
    duplicateRecordsCount,
    branches: branchSummaries,
    counts: {
      branches: branches.length,
      employees: employees.length,
      mobiles: mobiles.length,
      watches: watches.length,
      accessories: accessories.length,
      purchases: purchases.length,
      sales: sales.length,
      parties: parties.length,
      cashClosing: cashClosing.length,
      cashbook: cashbook.length,
      repairs: repairs.length,
      other: otherCollections.length,
    },
    normalizedJsonPayload: jsonText,
  };
}

/**
 * Preview restoration from the Offline IndexedDB / Local Disk Auto-Backup Vault.
 */
export async function previewOfflineDatabaseBackup(): Promise<RestorePreviewSummary> {
  const bestIdb = await loadBestValidOfflineSnapshot();
  if (bestIdb.snapshot) {
    const json = JSON.stringify({ database: bestIdb.snapshot });
    return buildRestorePreviewFromJson(
      json,
      'offline_db',
      `Offline IndexedDB Snapshot (${bestIdb.sourceSlotKey || 'primary'})`
    );
  }
  const silent = await loadLatestSilentLocalAutoBackup();
  if (silent.ok && silent.jsonContent) {
    return buildRestorePreviewFromJson(
      silent.jsonContent,
      'offline_db',
      silent.fileName || 'latest-auto-backup.json'
    );
  }
  return {
    valid: false,
    sourceType: 'offline_db',
    fileName: 'Offline Database',
    sha256: '',
    error: 'No valid offline database snapshot found on this device.',
    warnings: [],
    totalIncomingRecords: 0,
    newRecordsCount: 0,
    duplicateRecordsCount: 0,
    branches: [],
    counts: {
      branches: 0, employees: 0, mobiles: 0, watches: 0, accessories: 0,
      purchases: 0, sales: 0, parties: 0, cashClosing: 0, cashbook: 0, repairs: 0, other: 0,
    },
  };
}

/**
 * Execute a verified, atomic, rollback-protected restore:
 * 1. Saves a Pre-Restore Safety Backup of the current database BEFORE touching anything.
 * 2. Restores all collections via erpStore.restoreLocalBackupSafely (with branch isolation & atomic rollback).
 * 3. Logs the outcome in Restore History.
 */
export async function executeSafeVerifiedRestore(
  preview: RestorePreviewSummary,
  operator: string,
  operatorRole?: UserRole
): Promise<{
  ok: boolean;
  restoredRecords: number;
  branchesRestored: number;
  preRestoreBackupSaved: boolean;
  historyEntry: RestoreHistoryEntry;
  error?: string;
}> {
  const id = `rst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  if (!preview.valid || !preview.normalizedJsonPayload) {
    const failed: RestoreHistoryEntry = {
      id,
      timestamp: new Date().toISOString(),
      sourceType: preview.sourceType,
      fileName: preview.fileName,
      operator,
      restoredRecords: 0,
      branchesRestored: 0,
      preRestoreBackupSaved: false,
      sha256: preview.sha256,
      status: 'failed',
      errorMessage: preview.error || 'Invalid restore payload.',
    };
    appendRestoreHistory(failed);
    return {
      ok: false,
      restoredRecords: 0,
      branchesRestored: 0,
      preRestoreBackupSaved: false,
      historyEntry: failed,
      error: failed.errorMessage,
    };
  }

  // Step 1: Mandatory Pre-Restore Safety Backup of current DB
  let preRestoreBackupSaved = false;
  try {
    const currentSnapshot = erpStore.exportFullDatabase();
    const silentRes = await saveSilentLocalAutoBackup(currentSnapshot, `PRE_RESTORE_SAFETY_${Date.now()}.json`);
    preRestoreBackupSaved = silentRes.ok;
    void runAutomaticDailyExcelBackup(currentSnapshot, {
      trigger: 'manual',
      force: false,
    }).catch(() => {});
  } catch {
    // Continue even if current DB is empty on a fresh device
  }

  // Step 2: Execute restore with built-in atomic rollback inside erpStore.restoreLocalBackupSafely
  try {
    const result = await erpStore.restoreLocalBackupSafely(
      preview.normalizedJsonPayload,
      operator,
      operatorRole
    );
    const entry: RestoreHistoryEntry = {
      id,
      timestamp: new Date().toISOString(),
      sourceType: preview.sourceType,
      fileName: preview.fileName,
      operator,
      restoredRecords: result.restoredRecords,
      branchesRestored: result.branchesRestored,
      preRestoreBackupSaved,
      sha256: preview.sha256,
      status: 'success',
    };
    appendRestoreHistory(entry);
    return {
      ok: true,
      restoredRecords: result.restoredRecords,
      branchesRestored: result.branchesRestored,
      preRestoreBackupSaved,
      historyEntry: entry,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Restore failed and rolled back safely.';
    const rolledBack: RestoreHistoryEntry = {
      id,
      timestamp: new Date().toISOString(),
      sourceType: preview.sourceType,
      fileName: preview.fileName,
      operator,
      restoredRecords: 0,
      branchesRestored: 0,
      preRestoreBackupSaved,
      sha256: preview.sha256,
      status: 'rolled_back',
      errorMessage: msg,
    };
    appendRestoreHistory(rolledBack);
    return {
      ok: false,
      restoredRecords: 0,
      branchesRestored: 0,
      preRestoreBackupSaved,
      historyEntry: rolledBack,
      error: msg,
    };
  }
}
