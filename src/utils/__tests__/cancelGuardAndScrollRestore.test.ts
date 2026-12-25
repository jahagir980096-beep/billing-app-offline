import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildBranchViewKey,
  clearAllViewStates,
  clearViewState,
  getViewState,
  saveViewState,
} from '../viewStateRegistry';
import { hasFormSnapshotChanged } from '../../hooks/useCancelGuard';

describe('viewStateRegistry — branch-isolated scroll & row focus persistence', () => {
  beforeEach(() => {
    clearAllViewStates();
  });

  it('builds strictly branch-isolated view keys and defaults blank branch to ALL', () => {
    const plazaKey = buildBranchViewKey('br-plaza', 'inventory');
    const blueMaxKey = buildBranchViewKey('br-bluemax', 'inventory');
    const allKey = buildBranchViewKey('', 'inventory');
    const nullKey = buildBranchViewKey(null, 'inventory');

    expect(plazaKey).toBe('br-plaza::inventory');
    expect(blueMaxKey).toBe('br-bluemax::inventory');
    expect(plazaKey).not.toBe(blueMaxKey);
    expect(allKey).toBe('ALL::inventory');
    expect(nullKey).toBe('ALL::inventory');
  });

  it('preserves exact scrollTop, selectedKey, focusedSelector, and extra metadata across partial updates', () => {
    const key = buildBranchViewKey('br-plaza', 'sales_history');

    saveViewState(key, {
      scrollTop: 482,
      selectedKey: 'sale-0098',
      extra: { filter: 'today' },
    });

    // Updating only scrollTop preserves selectedKey and extra
    saveViewState(key, { scrollTop: 615 });

    const saved = getViewState(key);
    expect(saved).not.toBeNull();
    expect(saved?.scrollTop).toBe(615);
    expect(saved?.selectedKey).toBe('sale-0098');
    expect(saved?.extra).toEqual({ filter: 'today' });

    // Clamps negative scrollTop cleanly to 0
    saveViewState(key, { scrollTop: -40 });
    expect(getViewState(key)?.scrollTop).toBe(0);
  });

  it('isolates saved state across different branches for the same module', () => {
    const plazaKey = buildBranchViewKey('br-plaza', 'parties_customers');
    const alSaddKey = buildBranchViewKey('br-alsadd', 'parties_customers');

    saveViewState(plazaKey, { scrollTop: 320, selectedKey: 'cust-plaza-12' });
    saveViewState(alSaddKey, { scrollTop: 890, selectedKey: 'cust-alsadd-44' });

    expect(getViewState(plazaKey)?.selectedKey).toBe('cust-plaza-12');
    expect(getViewState(plazaKey)?.scrollTop).toBe(320);
    expect(getViewState(alSaddKey)?.selectedKey).toBe('cust-alsadd-44');
    expect(getViewState(alSaddKey)?.scrollTop).toBe(890);

    clearViewState(plazaKey);
    expect(getViewState(plazaKey)).toBeNull();
    expect(getViewState(alSaddKey)?.selectedKey).toBe('cust-alsadd-44');
  });

  it('enforces LRU capacity cap (120 entries) and clears everything on logout', () => {
    for (let i = 0; i < 130; i += 1) {
      saveViewState(`br-plaza::view-${i}`, { scrollTop: i * 10, selectedKey: `row-${i}` });
    }

    // Oldest 10 entries evicted
    expect(getViewState('br-plaza::view-0')).toBeNull();
    expect(getViewState('br-plaza::view-9')).toBeNull();
    // Newest entries preserved
    expect(getViewState('br-plaza::view-10')?.selectedKey).toBe('row-10');
    expect(getViewState('br-plaza::view-129')?.scrollTop).toBe(1290);

    clearAllViewStates();
    expect(getViewState('br-plaza::view-129')).toBeNull();
  });
});

describe('hasFormSnapshotChanged — dirty-only cancel guard accuracy', () => {
  it('returns false when form fields are completely untouched or only whitespace differs', () => {
    const initial = {
      name: '',
      barcode: '88001234',
      price: 0,
      isActive: true,
      notes: '',
    };

    expect(hasFormSnapshotChanged({ ...initial }, initial)).toBe(false);
    expect(
      hasFormSnapshotChanged(
        { ...initial, name: '   ', notes: ' \t ' },
        initial
      )
    ).toBe(false);
  });

  it('returns true as soon as any string, number, or boolean field is edited', () => {
    const initial = {
      name: '',
      barcode: '88001234',
      price: 150,
      isActive: true,
    };

    expect(hasFormSnapshotChanged({ ...initial, name: 'iPhone 16' }, initial)).toBe(true);
    expect(hasFormSnapshotChanged({ ...initial, price: 155 }, initial)).toBe(true);
    expect(hasFormSnapshotChanged({ ...initial, isActive: false }, initial)).toBe(true);
  });

  it('returns false again when user erases/reverts their edits back to initial state', () => {
    const initial = {
      supplierId: 'sup-1',
      amount: 0,
      remarks: 'SUPPLIER BILL SETTLEMENT',
    };

    const edited = { ...initial, amount: 500 };
    expect(hasFormSnapshotChanged(edited, initial)).toBe(true);

    const reverted = { ...edited, amount: 0 };
    expect(hasFormSnapshotChanged(reverted, initial)).toBe(false);
  });
});
