/**
 * MY ERP SHOP — In-memory View Scroll & Row Focus State Registry
 *
 * Preserves exact scrollTop, selected item/row key, and optional filter/limit metadata
 * across module navigations, modal open/close cycles, and Back navigation.
 * Strictly keyed by branch + viewKey to preserve multi-branch isolation.
 */

export interface SavedViewState {
  scrollTop: number;
  selectedKey: string | null;
  focusedSelector?: string;
  extra?: Record<string, unknown>;
  updatedAt: number;
}

const MAX_ENTRIES = 120;
const registry = new Map<string, SavedViewState>();

export function buildBranchViewKey(branchId: string | undefined | null, viewKey: string): string {
  const scope = (branchId || 'ALL').trim() || 'ALL';
  return `${scope}::${viewKey}`;
}

export function saveViewState(
  key: string,
  patch: Partial<Omit<SavedViewState, 'updatedAt'>>
): SavedViewState {
  const existing = registry.get(key);
  const next: SavedViewState = {
    scrollTop:
      typeof patch.scrollTop === 'number' && Number.isFinite(patch.scrollTop)
        ? Math.max(0, patch.scrollTop)
        : existing?.scrollTop ?? 0,
    selectedKey:
      patch.selectedKey !== undefined ? patch.selectedKey : existing?.selectedKey ?? null,
    focusedSelector:
      patch.focusedSelector !== undefined ? patch.focusedSelector : existing?.focusedSelector,
    extra:
      patch.extra !== undefined
        ? { ...(existing?.extra || {}), ...patch.extra }
        : existing?.extra,
    updatedAt: Date.now(),
  };

  // Refresh insertion order for simple LRU eviction
  registry.delete(key);
  registry.set(key, next);

  if (registry.size > MAX_ENTRIES) {
    const oldestKey = registry.keys().next().value;
    if (oldestKey !== undefined) {
      registry.delete(oldestKey);
    }
  }

  return next;
}

export function getViewState(key: string): SavedViewState | null {
  return registry.get(key) ?? null;
}

export function clearViewState(key: string): void {
  registry.delete(key);
}

export function clearAllViewStates(): void {
  registry.clear();
}
