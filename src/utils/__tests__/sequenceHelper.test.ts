import { describe, expect, it } from 'vitest';
import { generateUniqueDocId, nextSequentialNumber } from '../sequenceHelper';

describe('sequenceHelper — collision-safe IDs & sequential numbers (BUG-010)', () => {
  it('generates strictly unique, Firestore-safe IDs even under rapid back-to-back calls', () => {
    const ids = new Set<string>();
    const validIdPattern = /^[a-zA-Z0-9_-]+$/;
    for (let i = 0; i < 100; i++) {
      const id = generateUniqueDocId('drv');
      expect(validIdPattern.test(id)).toBe(true);
      expect(id.startsWith('drv-')).toBe(true);
      expect(ids.has(id)).toBe(false);
      ids.add(id);
    }
    expect(ids.size).toBe(100);
  });

  it('computes max existing numeric suffix + 1 so deletions never cause duplicate numbers', () => {
    // Even if only 2 records exist locally (0002 and 0007), next MUST be 0008 (not 0003!)
    const next = nextSequentialNumber('DRV-REC-', ['DRV-REC-0002', 'DRV-REC-0007']);
    expect(next).toBe('DRV-REC-0008');

    // Ignores other years/prefixes cleanly
    const nextTrf = nextSequentialNumber('TRF-2026-', ['TRF-2025-0099', 'TRF-2026-0005', null, undefined]);
    expect(nextTrf).toBe('TRF-2026-0006');

    // Fresh empty list starts at 0001
    expect(nextSequentialNumber('DCT-2026-', [])).toBe('DCT-2026-0001');
  });
});
