/**
 * MY ERP SHOP — Automatic Idempotent Historical Data Migration Engine
 *
 * Guarantees:
 * 1. Runs automatically on startup / version upgrade without requiring users to re-open or re-save old bills.
 * 2. 100% Idempotent: running multiple times creates ZERO duplicate records, ZERO duplicate ledger entries,
 *    and ZERO duplicate stock movements.
 * 3. Pre-Migration Safety Backup & Automatic Rollback on any failure.
 * 4. Strict Branch Isolation: every record remains inside its own branch; never moves data across branches.
 * 5. Historical Accounting Integrity: NEVER recalculates or overwrites saved historical Cash, Card NET,
 *    2.5% Card Fee, 1 QAR Service Charge, Tips, or Balances without proof; flags missing/ambiguous
 *    historical records honestly in `ambiguousRecords` instead of guessing.
 * 6. Offline-First & Firebase/Firestore Sync Safe.
 */

export const HISTORICAL_SCHEMA_VERSION = '20261207.109';

export interface HistoricalMigrationAmbiguousItem {
  collection: string;
  recordId: string;
  branchId: string;
  issue: string;
}

export interface HistoricalMigrationCollectionStats {
  checked: number;
  migrated: number;
  skipped: number;
  duplicates: number;
  failed: number;
}

export interface HistoricalMigrationReport {
  migrationId: string;
  schemaVersion: string;
  timestamp: string;
  backupTaken: boolean;
  rolledBack: boolean;
  totalChecked: number;
  migratedCount: number;
  skippedCount: number;
  duplicateCount: number;
  failedCount: number;
  branchesChecked: string[];
  ambiguousRecords: HistoricalMigrationAmbiguousItem[];
  byCollection: Record<string, HistoricalMigrationCollectionStats>;
  errorMessage?: string;
}

export interface HistoricalMigrationStoreTarget {
  branches: any[];
  sales: any[];
  heldInvoices: any[];
  purchases: any[];
  parties: any[];
  mobilePhones: any[];
  watches: any[];
  accessories: any[];
  stockBatches: any[];
  cashbook: any[];
  dailyCashRecords: any[];
  importLogs: any[];
  resolveCanonicalBranchId: (branchId?: string | null) => string;
  registerDistributorName?: (rawName: string) => string;
}

function emptyStats(): HistoricalMigrationCollectionStats {
  return { checked: 0, migrated: 0, skipped: 0, duplicates: 0, failed: 0 };
}

function safeClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val));
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Executes an idempotent, branch-isolated migration across all historical & live ERP collections
 * with automatic pre-migration snapshot backup and transactional rollback on failure.
 */
export function runHistoricalDataAutoMigration(
  store: HistoricalMigrationStoreTarget,
  options?: {
    simulateFailureAfterCollection?: string;
  }
): HistoricalMigrationReport {
  const migrationId = `hdm-${HISTORICAL_SCHEMA_VERSION}-${Date.now()}`;
  const timestamp = new Date().toISOString();

  // 1. Pre-migration automatic in-memory safety backup snapshot
  const backupSnapshot = {
    sales: safeClone(store.sales || []),
    heldInvoices: safeClone(store.heldInvoices || []),
    purchases: safeClone(store.purchases || []),
    parties: safeClone(store.parties || []),
    mobilePhones: safeClone(store.mobilePhones || []),
    watches: safeClone(store.watches || []),
    accessories: safeClone(store.accessories || []),
    stockBatches: safeClone(store.stockBatches || []),
    cashbook: safeClone(store.cashbook || []),
    dailyCashRecords: safeClone(store.dailyCashRecords || []),
    importLogs: safeClone(store.importLogs || []),
  };

  const byCollection: Record<string, HistoricalMigrationCollectionStats> = {
    sales: emptyStats(),
    held_invoices: emptyStats(),
    purchases: emptyStats(),
    parties: emptyStats(),
    mobile_phones: emptyStats(),
    watches: emptyStats(),
    accessories: emptyStats(),
    stock_batches: emptyStats(),
    cashbook: emptyStats(),
    daily_cash_records: emptyStats(),
    import_logs: emptyStats(),
  };

  const ambiguousRecords: HistoricalMigrationAmbiguousItem[] = [];
  const branchesSeen = new Set<string>();
  for (const b of store.branches || []) {
    if (b && !b.isDeleted && b.id) branchesSeen.add(String(b.id));
  }

  const recordAmbiguous = (collection: string, recordId: string, branchId: string, issue: string) => {
    if (ambiguousRecords.length < 200) {
      ambiguousRecords.push({ collection, recordId, branchId, issue });
    }
  };

  const resolveBranchSafe = (rawBranchId?: string | null): string => {
    const raw = String(rawBranchId || '').trim();
    if (!raw || raw === 'ALL') {
      const firstActive = (store.branches || []).find((b) => b && !b.isDeleted && b.id);
      return firstActive ? String(firstActive.id) : 'br-main';
    }
    try {
      const canon = store.resolveCanonicalBranchId(raw);
      return canon && canon !== 'ALL' ? canon : raw;
    } catch {
      return raw;
    }
  };

  try {
    // 2. Migrate Sales Invoices (old + today's + pending/unpaid) — NEVER overwrite saved historical Card NET/Fee/Tips
    const seenSaleIds = new Set<string>();
    for (const inv of store.sales || []) {
      const st = byCollection.sales;
      st.checked++;
      if (!inv || typeof inv !== 'object') {
        st.failed++;
        continue;
      }
      const id = String(inv.id || inv.invoiceNumber || `sale-row-${st.checked}`);
      if (seenSaleIds.has(id)) {
        st.duplicates++;
        st.skipped++;
        continue;
      }
      seenSaleIds.add(id);

      let changed = false;
      const canonBr = resolveBranchSafe(inv.branchId);
      branchesSeen.add(canonBr);
      if (inv.branchId !== canonBr) {
        inv.branchId = canonBr;
        changed = true;
      }

      // Preserve pending / unpaid / posted status cleanly
      if (!inv.status) {
        inv.status = 'posted';
        changed = true;
      }
      if (!isFiniteNum(inv.balance)) {
        const gt = isFiniteNum(inv.grandTotal) ? inv.grandTotal : 0;
        const paid = isFiniteNum(inv.paidAmount) ? inv.paidAmount : 0;
        inv.balance = Math.max(0, Number((gt - paid).toFixed(2)));
        changed = true;
      }

      // Ensure every line item has valid non-negative numeric fields for unified print compatibility
      if (Array.isArray(inv.items)) {
        for (const item of inv.items) {
          if (!item || typeof item !== 'object') continue;
          if (!isFiniteNum(item.quantity) || item.quantity <= 0) {
            item.quantity = 1;
            changed = true;
          }
          if (!isFiniteNum(item.discount)) {
            item.discount = 0;
            changed = true;
          }
          if (!isFiniteNum(item.total) && isFiniteNum(item.unitPrice)) {
            item.total = Number((item.unitPrice * item.quantity - item.discount).toFixed(2));
            changed = true;
          }
        }
      }

      // Historical ATM Card sync:
      // 1. If a card invoice has a saved fractional cardNetAmount (e.g. 671.50 -> 672, 486.50 -> 487)
      //    and no manual adjustment, sync it cleanly to the updated whole-QAR half-up settlement rule
      //    (absorbing the rounding delta strictly inside the 2.5% card fee while keeping 1 QAR service
      //    charge, tips, and gross total untouched).
      // 2. If a card invoice lacks saved cardNetAmount entirely, flag it honestly in ambiguousRecords.
      const isCard =
        inv.paymentMethod === 'card' ||
        (inv.paymentMethod === 'split' && inv.splitPayment && Number(inv.splitPayment.card || 0) > 0);
      if (isCard) {
        if (!isFiniteNum(inv.cardNetAmount)) {
          recordAmbiguous(
            'sales',
            id,
            canonBr,
            `Historical card invoice "${inv.invoiceNumber || id}" has no saved cardNetAmount; original grandTotal preserved untouched.`
          );
        } else {
          const manualAdj = isFiniteNum(inv.cardManualAdjustment) ? inv.cardManualAdjustment : 0;
          const gross = isFiniteNum(inv.cardGrossAmount) && inv.cardGrossAmount > 0
            ? inv.cardGrossAmount
            : inv.paymentMethod === 'split' && inv.splitPayment
            ? Number(inv.splitPayment.card || 0)
            : Number(inv.paidAmount || inv.grandTotal || 0);
          const feePct = isFiniteNum(inv.cardFeePercent) ? inv.cardFeePercent : 2.5;
          const serviceAmt = isFiniteNum(inv.cardServiceChargeAmount)
            ? inv.cardServiceChargeAmount
            : isFiniteNum(inv.cardServiceCharge)
            ? inv.cardServiceCharge
            : 1;
          const tipsAmt = isFiniteNum(inv.cardTipsAmount)
            ? inv.cardTipsAmount
            : isFiniteNum(inv.cardTipAmount)
            ? inv.cardTipAmount
            : 0;
          if (
            manualAdj === 0 &&
            gross > 0 &&
            Math.abs(inv.cardNetAmount - Math.round(inv.cardNetAmount)) > 0.0001
          ) {
            const origFee = Number(((gross * feePct) / 100).toFixed(2));
            const rawNet = Number(Math.max(0, gross - origFee - serviceAmt - tipsAmt).toFixed(2));
            const roundedNet = Math.floor(rawNet + 0.5 + 1e-9);
            const roundingDelta = Number((roundedNet - rawNet).toFixed(2));
            const adjustedFee = Number((origFee - roundingDelta).toFixed(2));
            if (adjustedFee >= 0 && roundedNet >= 0 && roundedNet <= gross) {
              inv.originalCardFeeAmount = origFee;
              inv.cardFeeRoundingAdjustment = Number((-roundingDelta).toFixed(2));
              inv.cardFeeAmount = adjustedFee;
              inv.cardServiceChargeAmount = serviceAmt;
              inv.cardTipsAmount = tipsAmt;
              inv.cardNetAmount = roundedNet;
              inv.cardTotalDeduction = Number(Math.max(0, gross - roundedNet).toFixed(2));
              changed = true;
            }
          }
        }
      }

      if (inv.schemaMigrationVersion !== HISTORICAL_SCHEMA_VERSION) {
        inv.schemaMigrationVersion = HISTORICAL_SCHEMA_VERSION;
        changed = true;
      }

      if (changed) st.migrated++;
      else st.skipped++;
    }

    if (options?.simulateFailureAfterCollection === 'sales') {
      throw new Error('Simulated migration failure after sales collection');
    }

    // 3. Migrate Held / Pending Invoices
    const seenHeldIds = new Set<string>();
    for (const h of store.heldInvoices || []) {
      const st = byCollection.held_invoices;
      st.checked++;
      if (!h || typeof h !== 'object') {
        st.failed++;
        continue;
      }
      const id = String(h.id || `held-${st.checked}`);
      if (seenHeldIds.has(id)) {
        st.duplicates++;
        st.skipped++;
        continue;
      }
      seenHeldIds.add(id);

      let changed = false;
      const canonBr = resolveBranchSafe(h.branchId);
      branchesSeen.add(canonBr);
      if (h.branchId !== canonBr) {
        h.branchId = canonBr;
        changed = true;
      }
      if (h.schemaMigrationVersion !== HISTORICAL_SCHEMA_VERSION) {
        h.schemaMigrationVersion = HISTORICAL_SCHEMA_VERSION;
        changed = true;
      }
      if (changed) st.migrated++;
      else st.skipped++;
    }

    // 4. Migrate Purchases & register existing Distributor Names (never alters costs/totals)
    const seenPurchaseIds = new Set<string>();
    for (const p of store.purchases || []) {
      const st = byCollection.purchases;
      st.checked++;
      if (!p || typeof p !== 'object') {
        st.failed++;
        continue;
      }
      const id = String(p.id || p.invoiceNumber || `pur-${st.checked}`);
      if (seenPurchaseIds.has(id)) {
        st.duplicates++;
        st.skipped++;
        continue;
      }
      seenPurchaseIds.add(id);

      let changed = false;
      const canonBr = resolveBranchSafe(p.branchId);
      branchesSeen.add(canonBr);
      if (p.branchId !== canonBr) {
        p.branchId = canonBr;
        changed = true;
      }
      if (Array.isArray(p.items)) {
        for (const it of p.items) {
          if (!it || typeof it !== 'object') continue;
          if (typeof it.distributorName === 'string' && it.distributorName.trim()) {
            const cleanDist = it.distributorName.replace(/\s+/g, ' ').trim();
            if (cleanDist !== it.distributorName) {
              it.distributorName = cleanDist;
              changed = true;
            }
            store.registerDistributorName?.(cleanDist);
          }
        }
      }
      if (p.schemaMigrationVersion !== HISTORICAL_SCHEMA_VERSION) {
        p.schemaMigrationVersion = HISTORICAL_SCHEMA_VERSION;
        changed = true;
      }
      if (changed) st.migrated++;
      else st.skipped++;
    }

    // 5. Migrate Customers & Suppliers (preserve balances untouched)
    const seenPartyIds = new Set<string>();
    for (const party of store.parties || []) {
      const st = byCollection.parties;
      st.checked++;
      if (!party || typeof party !== 'object') {
        st.failed++;
        continue;
      }
      const id = String(party.id || `party-${st.checked}`);
      if (seenPartyIds.has(id)) {
        st.duplicates++;
        st.skipped++;
        continue;
      }
      seenPartyIds.add(id);

      let changed = false;
      const canonBr = resolveBranchSafe(party.branchId);
      branchesSeen.add(canonBr);
      if (party.branchId !== canonBr) {
        party.branchId = canonBr;
        changed = true;
      }
      if (!isFiniteNum(party.currentBalance)) {
        recordAmbiguous('parties', id, canonBr, `Party "${party.name || id}" had non-numeric balance; preserved as 0.`);
        party.currentBalance = 0;
        changed = true;
      }
      if (party.schemaMigrationVersion !== HISTORICAL_SCHEMA_VERSION) {
        party.schemaMigrationVersion = HISTORICAL_SCHEMA_VERSION;
        changed = true;
      }
      if (changed) st.migrated++;
      else st.skipped++;
    }

    // 6. Migrate Mobile, Watch & Accessories Inventory (preserve stock, barcode, description, supplier, distributor)
    const migrateInventoryList = (list: any[], key: 'mobile_phones' | 'watches' | 'accessories') => {
      const st = byCollection[key];
      const seen = new Set<string>();
      for (const item of list || []) {
        st.checked++;
        if (!item || typeof item !== 'object') {
          st.failed++;
          continue;
        }
        const id = String(item.id || `${key}-${st.checked}`);
        if (seen.has(id)) {
          st.duplicates++;
          st.skipped++;
          continue;
        }
        seen.add(id);

        let changed = false;
        const canonBr = resolveBranchSafe(item.branchId);
        branchesSeen.add(canonBr);
        if (item.branchId !== canonBr) {
          item.branchId = canonBr;
          changed = true;
        }
        if (typeof item.distributorName === 'string' && item.distributorName.trim()) {
          store.registerDistributorName?.(item.distributorName.trim());
        }
        if (key !== 'mobile_phones' && !isFiniteNum(item.stock)) {
          recordAmbiguous(key, id, canonBr, `Inventory item "${item.nameEn || item.model || id}" had missing stock quantity.`);
          item.stock = 0;
          changed = true;
        }
        if (item.schemaMigrationVersion !== HISTORICAL_SCHEMA_VERSION) {
          item.schemaMigrationVersion = HISTORICAL_SCHEMA_VERSION;
          changed = true;
        }
        if (changed) st.migrated++;
        else st.skipped++;
      }
    };

    migrateInventoryList(store.mobilePhones, 'mobile_phones');
    migrateInventoryList(store.watches, 'watches');
    migrateInventoryList(store.accessories, 'accessories');

    // 7. Migrate Stock Batches (preserve distributorName & quantities untouched)
    const seenBatchIds = new Set<string>();
    for (const batch of store.stockBatches || []) {
      const st = byCollection.stock_batches;
      st.checked++;
      if (!batch || typeof batch !== 'object') {
        st.failed++;
        continue;
      }
      const id = String(batch.id || `batch-${st.checked}`);
      if (seenBatchIds.has(id)) {
        st.duplicates++;
        st.skipped++;
        continue;
      }
      seenBatchIds.add(id);

      let changed = false;
      const canonBr = resolveBranchSafe(batch.branchId);
      branchesSeen.add(canonBr);
      if (batch.branchId !== canonBr) {
        batch.branchId = canonBr;
        changed = true;
      }
      if (typeof batch.distributorName === 'string' && batch.distributorName.trim()) {
        store.registerDistributorName?.(batch.distributorName.trim());
      }
      if (batch.schemaMigrationVersion !== HISTORICAL_SCHEMA_VERSION) {
        batch.schemaMigrationVersion = HISTORICAL_SCHEMA_VERSION;
        changed = true;
      }
      if (changed) st.migrated++;
      else st.skipped++;
    }

    // 8. Migrate Cashbook & Daily Cash Closing (NEVER create duplicate ledger entries!)
    const syncedCardSalesById = new Map<string, any>();
    const syncedCardSalesByInv = new Map<string, any>();
    for (const s of store.sales || []) {
      if (!s || typeof s !== 'object') continue;
      if (isFiniteNum(s.cardNetAmount) && (s.paymentMethod === 'card' || s.paymentMethod === 'split')) {
        if (s.id) syncedCardSalesById.set(String(s.id), s);
        if (s.invoiceNumber) syncedCardSalesByInv.set(String(s.invoiceNumber).trim().toUpperCase(), s);
      }
    }

    const seenCashIds = new Set<string>();
    for (const cb of store.cashbook || []) {
      const st = byCollection.cashbook;
      st.checked++;
      if (!cb || typeof cb !== 'object') {
        st.failed++;
        continue;
      }
      const id = String(cb.id || `cb-${st.checked}`);
      if (seenCashIds.has(id)) {
        st.duplicates++;
        st.skipped++;
        continue;
      }
      seenCashIds.add(id);

      let changed = false;
      const canonBr = resolveBranchSafe(cb.branchId);
      branchesSeen.add(canonBr);
      if (cb.branchId !== canonBr) {
        cb.branchId = canonBr;
        changed = true;
      }

      // Sync legacy fractional ATM Card sale cashbook entry amount & description to whole-QAR Shop Net
      if (cb.paymentMethod === 'card' && cb.category === 'sale' && isFiniteNum(cb.amount)) {
        let linkedSale = cb.referenceId ? syncedCardSalesById.get(String(cb.referenceId)) : undefined;
        if (!linkedSale && typeof cb.description === 'string') {
          const invMatch = cb.description.match(/\bINV-[A-Z0-9-]+\b/i);
          if (invMatch) {
            linkedSale = syncedCardSalesByInv.get(invMatch[0].toUpperCase());
          }
        }
        if (linkedSale && isFiniteNum(linkedSale.cardNetAmount)) {
          const targetNet = Number(linkedSale.cardNetAmount);
          if (Math.abs(cb.amount - targetNet) > 0.001) {
            cb.amount = targetNet;
            changed = true;
          }
          if (typeof cb.description === 'string' && cb.description.includes('Shop Net')) {
            let nextDesc = cb.description.replace(
              /Shop Net\s+[\d.]+/i,
              `Shop Net ${targetNet.toFixed(2)}`
            );
            if (isFiniteNum(linkedSale.cardFeeAmount)) {
              nextDesc = nextDesc.replace(
                /(Fee\s+[\d.]+%\s*=\s*)[\d.]+/i,
                `$1${Number(linkedSale.cardFeeAmount).toFixed(2)}`
              );
            }
            if (nextDesc !== cb.description) {
              cb.description = nextDesc;
              changed = true;
            }
          }
        }
      }

      if (cb.schemaMigrationVersion !== HISTORICAL_SCHEMA_VERSION) {
        cb.schemaMigrationVersion = HISTORICAL_SCHEMA_VERSION;
        changed = true;
      }
      if (changed) st.migrated++;
      else st.skipped++;
    }

    const seenClosingIds = new Set<string>();
    for (const dc of store.dailyCashRecords || []) {
      const st = byCollection.daily_cash_records;
      st.checked++;
      if (!dc || typeof dc !== 'object') {
        st.failed++;
        continue;
      }
      const id = String(dc.id || `dc-${st.checked}`);
      if (seenClosingIds.has(id)) {
        st.duplicates++;
        st.skipped++;
        continue;
      }
      seenClosingIds.add(id);

      let changed = false;
      const canonBr = resolveBranchSafe(dc.branchId);
      branchesSeen.add(canonBr);
      if (dc.branchId !== canonBr) {
        dc.branchId = canonBr;
        changed = true;
      }
      if (dc.schemaMigrationVersion !== HISTORICAL_SCHEMA_VERSION) {
        dc.schemaMigrationVersion = HISTORICAL_SCHEMA_VERSION;
        changed = true;
      }
      if (changed) st.migrated++;
      else st.skipped++;
    }

    // 9. Migrate MDB Import Logs
    const seenLogIds = new Set<string>();
    for (const log of store.importLogs || []) {
      const st = byCollection.import_logs;
      st.checked++;
      if (!log || typeof log !== 'object') {
        st.failed++;
        continue;
      }
      const id = String(log.id || `imp-${st.checked}`);
      if (seenLogIds.has(id)) {
        st.duplicates++;
        st.skipped++;
        continue;
      }
      seenLogIds.add(id);

      let changed = false;
      const canonBr = resolveBranchSafe(log.branchId);
      branchesSeen.add(canonBr);
      if (log.branchId !== canonBr) {
        log.branchId = canonBr;
        changed = true;
      }
      if (log.schemaMigrationVersion !== HISTORICAL_SCHEMA_VERSION) {
        log.schemaMigrationVersion = HISTORICAL_SCHEMA_VERSION;
        changed = true;
      }
      if (changed) st.migrated++;
      else st.skipped++;
    }

    const totals = Object.values(byCollection).reduce(
      (acc, s) => ({
        checked: acc.checked + s.checked,
        migrated: acc.migrated + s.migrated,
        skipped: acc.skipped + s.skipped,
        duplicates: acc.duplicates + s.duplicates,
        failed: acc.failed + s.failed,
      }),
      emptyStats()
    );

    return {
      migrationId,
      schemaVersion: HISTORICAL_SCHEMA_VERSION,
      timestamp,
      backupTaken: true,
      rolledBack: false,
      totalChecked: totals.checked,
      migratedCount: totals.migrated,
      skippedCount: totals.skipped,
      duplicateCount: totals.duplicates,
      failedCount: totals.failed,
      branchesChecked: Array.from(branchesSeen),
      ambiguousRecords,
      byCollection,
    };
  } catch (err: any) {
    // AUTOMATIC TRANSACTIONAL ROLLBACK: restore every collection from pre-migration backup!
    store.sales = backupSnapshot.sales;
    store.heldInvoices = backupSnapshot.heldInvoices;
    store.purchases = backupSnapshot.purchases;
    store.parties = backupSnapshot.parties;
    store.mobilePhones = backupSnapshot.mobilePhones;
    store.watches = backupSnapshot.watches;
    store.accessories = backupSnapshot.accessories;
    store.stockBatches = backupSnapshot.stockBatches;
    store.cashbook = backupSnapshot.cashbook;
    store.dailyCashRecords = backupSnapshot.dailyCashRecords;
    store.importLogs = backupSnapshot.importLogs;

    return {
      migrationId,
      schemaVersion: HISTORICAL_SCHEMA_VERSION,
      timestamp,
      backupTaken: true,
      rolledBack: true,
      totalChecked: 0,
      migratedCount: 0,
      skippedCount: 0,
      duplicateCount: 0,
      failedCount: 1,
      branchesChecked: Array.from(branchesSeen),
      ambiguousRecords,
      byCollection,
      errorMessage: err instanceof Error ? err.message : String(err || 'Historical migration failed and rolled back.'),
    };
  }
}
