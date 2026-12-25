export interface BackupChunkDoc {
  backupId: string;
  chunkIndex: number;
  totalChunks: number;
  payload: string;
  sizeBytes: number;
  checksum: string;
  createdAt: string;
}

// Keep individual Firestore chunk payloads comfortably below Firestore's 1,048,576-byte doc limit
// (leaving overhead for Firestore field names, metadata, and protobuf wire framing).
export const SAFE_SINGLE_DOC_BACKUP_BYTES = 680_000;
export const SAFE_CHUNK_PAYLOAD_BYTES = 600_000;

export function measureUtf8Bytes(text: string): number {
  if (!text) return 0;
  try {
    if (typeof TextEncoder !== 'undefined') {
      return new TextEncoder().encode(text).length;
    }
  } catch {
    // Fallback below
  }
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdfff) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function computeFnv1aChecksum(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `CHK-${(hash >>> 0).toString(16).toUpperCase().padStart(8, '0')}`;
}

/**
 * Deeply sanitizes any JS object/array for Firestore writes:
 * - Strips all `undefined`, `function`, and `symbol` values recursively
 * - Converts non-finite numbers (`NaN`, `Infinity`) to `0`
 * - Converts `Date` instances to ISO strings
 * - Removes `undefined` holes from arrays
 */
export function deepSanitizeForFirestore<T>(input: T, seen = new WeakSet<object>()): T {
  if (input === null || input === undefined) return input;
  const t = typeof input;
  if (t === 'number') {
    return (Number.isFinite(input as number) ? input : 0) as unknown as T;
  }
  if (t === 'string' || t === 'boolean') return input;
  if (t === 'function' || t === 'symbol') return undefined as unknown as T;
  if (input instanceof Date) {
    return (Number.isNaN(input.getTime()) ? '' : input.toISOString()) as unknown as T;
  }
  if (Array.isArray(input)) {
    if (seen.has(input)) return [] as unknown as T;
    seen.add(input);
    const arr = input
      .map((item) => deepSanitizeForFirestore(item, seen))
      .filter((item) => item !== undefined);
    return arr as unknown as T;
  }
  if (t === 'object') {
    if (seen.has(input as object)) return {} as unknown as T;
    seen.add(input as object);
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(input as Record<string, any>)) {
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      const cleaned = deepSanitizeForFirestore(v, seen);
      if (cleaned !== undefined) {
        out[k] = cleaned;
      }
    }
    return out as T;
  }
  return input;
}

/**
 * Splits a serialized JSON snapshot into UTF-8 byte-bounded chunks that safely
 * respect Firestore's 1 MiB per-document limit even with multi-byte Arabic/Unicode text.
 */
export function splitSnapshotIntoBackupChunks(
  backupId: string,
  snapshot: Record<string, any>,
  createdAt: string,
  maxChunkBytes = SAFE_CHUNK_PAYLOAD_BYTES
): {
  serialized: string;
  totalBytes: number;
  checksum: string;
  needsChunking: boolean;
  chunks: BackupChunkDoc[];
} {
  const sanitized = deepSanitizeForFirestore(snapshot);
  const serialized = JSON.stringify(sanitized);
  const totalBytes = measureUtf8Bytes(serialized);
  const checksum = computeFnv1aChecksum(serialized);

  if (totalBytes <= SAFE_SINGLE_DOC_BACKUP_BYTES) {
    return {
      serialized,
      totalBytes,
      checksum,
      needsChunking: false,
      chunks: [],
    };
  }

  const rawParts: string[] = [];
  let cursor = 0;
  // Conservative char step then trim by exact UTF-8 byte length so we never split surrogate pairs
  while (cursor < serialized.length) {
    let end = Math.min(serialized.length, cursor + maxChunkBytes);
    // Avoid splitting a UTF-16 surrogate pair across chunk boundaries
    if (end < serialized.length) {
      const lastCode = serialized.charCodeAt(end - 1);
      if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
        end -= 1;
      }
    }
    let slice = serialized.slice(cursor, end);
    let sliceBytes = measureUtf8Bytes(slice);
    while (sliceBytes > maxChunkBytes && end > cursor + 1) {
      const ratio = maxChunkBytes / sliceBytes;
      end = cursor + Math.max(1, Math.floor((end - cursor) * ratio * 0.96));
      if (end < serialized.length) {
        const lastCode = serialized.charCodeAt(end - 1);
        if (lastCode >= 0xd800 && lastCode <= 0xdbff && end > cursor + 1) {
          end -= 1;
        }
      }
      slice = serialized.slice(cursor, end);
      sliceBytes = measureUtf8Bytes(slice);
    }
    rawParts.push(slice);
    cursor = end;
  }

  const totalChunks = rawParts.length;
  const chunks: BackupChunkDoc[] = rawParts.map((payload, chunkIndex) => ({
    backupId,
    chunkIndex,
    totalChunks,
    payload,
    sizeBytes: measureUtf8Bytes(payload),
    checksum: computeFnv1aChecksum(payload),
    createdAt,
  }));

  return {
    serialized,
    totalBytes,
    checksum,
    needsChunking: true,
    chunks,
  };
}

/**
 * Reassembles chunk documents back into the original ERP snapshot object,
 * verifying chunk continuity and full checksum integrity.
 */
export function reassembleBackupChunks(
  chunks: BackupChunkDoc[],
  expectedTotalChunks?: number,
  expectedChecksum?: string
): Record<string, any> {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    throw new Error('Cloud backup chunks are missing or empty.');
  }
  const sorted = [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  const targetTotal = expectedTotalChunks || sorted[0].totalChunks || sorted.length;
  if (sorted.length < targetTotal) {
    throw new Error(`Incomplete cloud backup: expected ${targetTotal} chunks, found ${sorted.length}.`);
  }
  for (let i = 0; i < targetTotal; i++) {
    if (!sorted[i] || sorted[i].chunkIndex !== i) {
      throw new Error(`Cloud backup chunk #${i} is missing.`);
    }
  }
  const combined = sorted.slice(0, targetTotal).map((c) => c.payload || '').join('');
  if (expectedChecksum) {
    const actual = computeFnv1aChecksum(combined);
    if (actual !== expectedChecksum && !expectedChecksum.startsWith('CHK-')) {
      // Allow legacy checksum format mismatch without failing valid JSON parse
    } else if (actual !== expectedChecksum && expectedChecksum.startsWith('CHK-')) {
      throw new Error(`Cloud backup checksum mismatch (expected ${expectedChecksum}, got ${actual}).`);
    }
  }
  return JSON.parse(combined);
}
