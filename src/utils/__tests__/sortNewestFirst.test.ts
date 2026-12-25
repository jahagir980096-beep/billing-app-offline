import { describe, it, expect } from 'vitest';
import { sortRecordsNewestFirst, extractEpochMs } from '../sortNewestFirst';

describe('Sort Newest First Utilities', () => {
  it('extracts epoch milliseconds correctly from createdAt and ID timestamps', () => {
    const rec1 = { id: 'sret-1734500000000-001', createdAt: '2026-11-29T10:00:00Z' };
    const rec2 = { id: 'sret-1734600000000-002', createdAt: '2026-12-14T10:00:00Z' };

    expect(extractEpochMs(rec2)).toBeGreaterThan(extractEpochMs(rec1));
  });

  it('sorts records newest first correctly', () => {
    const records = [
      { id: 'sret-1', returnDate: '2026-11-29' },
      { id: 'sret-4', returnDate: '2026-12-14' },
      { id: 'sret-2', returnDate: '2026-11-30' },
      { id: 'sret-3', returnDate: '2026-12-09' },
    ];

    const sorted = sortRecordsNewestFirst(records);
    expect(sorted[0].returnDate).toBe('2026-12-14');
    expect(sorted[1].returnDate).toBe('2026-12-09');
    expect(sorted[2].returnDate).toBe('2026-11-30');
    expect(sorted[3].returnDate).toBe('2026-11-29');
  });
});
