/**
 * ERP Sorting Helpers - Guarantees recently added items & transactions appear on TOP (newest first)
 * while preserving FIFO stock accounting, batch deduction order, and canonical product groupings.
 */

export interface SortableRecord {
  id?: string;
  createdAt?: string;
  updatedAt?: string;
  timestamp?: string;
  requestedAt?: string;
  date?: string;
  returnDate?: string;
  saleDate?: string;
  purchaseDate?: string;
  collectionDate?: string;
  serviceDate?: string;
  [key: string]: any;
}

export function extractEpochMs(rec: SortableRecord | null | undefined): number {
  if (!rec) return 0;
  // 1. Explicit timestamp fields
  const tStr = rec.createdAt || rec.timestamp || rec.requestedAt || rec.updatedAt;
  if (tStr) {
    const ms = Date.parse(tStr);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  // 2. Date fields (YYYY-MM-DD or YYYY-MM-DD HH:mm:ss)
  const dStr = rec.returnDate || rec.saleDate || rec.purchaseDate || rec.collectionDate || rec.serviceDate || rec.date;
  if (dStr) {
    const dClean = String(dStr).trim().slice(0, 10);
    const ms = Date.parse(`${dClean}T00:00:00Z`);
    if (Number.isFinite(ms) && ms > 0) {
      const timePart = String(dStr).trim().slice(11, 19);
      if (/^\d{2}:\d{2}/.test(timePart)) {
        const [hh, mm, ss = '00'] = timePart.split(':');
        return ms + Number(hh) * 3600000 + Number(mm) * 60000 + Number(ss) * 1000;
      }
      return ms;
    }
  }
  // 3. Epoch embedded inside record ID (e.g. sret-1734567890123-...)
  const idStr = String(rec.id || '');
  const matchEpoch = idStr.match(/(?:-|_)(\d{13})(?:-|$)/);
  if (matchEpoch) {
    const ms = Number(matchEpoch[1]);
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  const match10 = idStr.match(/(?:-|_)(\d{10})(?:-|$)/);
  if (match10) {
    const ms = Number(match10[1]) * 1000;
    if (Number.isFinite(ms) && ms > 0) return ms;
  }
  return 0;
}

export function sortRecordsNewestFirst<T extends SortableRecord>(items: T[]): T[] {
  if (!Array.isArray(items) || items.length <= 1) return items;
  return [...items].sort((a, b) => {
    const epochA = extractEpochMs(a);
    const epochB = extractEpochMs(b);
    if (epochA !== epochB) {
      return epochB - epochA; // Newest first (highest epoch first)
    }
    // Fallback tie-breaker by ID descending
    const idA = String(a.id || '');
    const idB = String(b.id || '');
    return idB.localeCompare(idA);
  });
}
