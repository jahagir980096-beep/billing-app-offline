/**
 * Collision-safe document ID and sequential reference number generators.
 * - IDs strictly match Firestore rule `isValidId`: ^[a-zA-Z0-9_-]+$
 * - Sequential numbers scan the maximum existing numeric suffix for a given prefix
 *   so deletions, branch-scoped views, or rapid consecutive creations never reuse numbers.
 */

let monotonicCounter = 0;

export function generateUniqueDocId(prefix: string): string {
  const safePrefix = String(prefix || 'doc')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '') || 'doc';
  monotonicCounter = (monotonicCounter + 1) % 100000;
  const seqPart = monotonicCounter.toString(36);
  const randPart = Math.random().toString(36).slice(2, 6);
  return `${safePrefix}-${Date.now()}-${seqPart}${randPart}`;
}

export function nextSequentialNumber(
  prefix: string,
  existingNumbers: Array<string | undefined | null>,
  padLen = 4
): string {
  const cleanPrefix = String(prefix || '');
  const escaped = cleanPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const matcher = new RegExp(`^${escaped}(\\d+)$`, 'i');

  let maxNum = 0;
  let matchingCount = 0;

  for (const raw of existingNumbers) {
    if (!raw) continue;
    const trimmed = String(raw).trim();
    const match = trimmed.match(matcher);
    if (match) {
      matchingCount += 1;
      const parsed = parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }

  const next = Math.max(maxNum, matchingCount) + 1;
  return `${cleanPrefix}${String(next).padStart(padLen, '0')}`;
}
