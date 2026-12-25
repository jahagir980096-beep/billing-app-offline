import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getViewState, saveViewState } from '../utils/viewStateRegistry';

export interface UseListFocusScrollRestoreOptions<T> {
  /** Unique branch-scoped key (use buildBranchViewKey(branchId, 'inventory')) */
  viewKey: string;
  /** Current rendered items in order */
  items: T[];
  /** Extracts a stable unique string key per item/row */
  getItemKey: (item: T) => string;
  /** Ref to the scrollable list/table container */
  containerRef: React.RefObject<HTMLElement | null>;
  /** Optional controlled selected key (e.g. when view already owns selectedUid state) */
  controlledSelectedKey?: string | null;
  /** Optional setter for controlled selected key */
  onSelectedKeyChange?: (key: string | null) => void;
  /** Called when Enter is pressed on the currently selected row */
  onActivateItem?: (item: T, index: number) => void;
  /** Set true while a detail/edit modal is open over this list; flipping true->false triggers focus & scroll restore */
  isOverlayOpen?: boolean;
  /** Data attribute placed on each row element (default: 'data-erp-row-key') */
  rowAttr?: string;
}

function escapeAttrValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/["\\]/g, '\\$&');
}

function resolveScrollElement(el: HTMLElement | null): HTMLElement | null {
  if (!el || typeof window === 'undefined') return el;
  const isVerticallyScrollable = (node: HTMLElement) => {
    const style = window.getComputedStyle(node);
    const oy = style.overflowY;
    return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
  };
  if (isVerticallyScrollable(el)) return el;
  let parent = el.parentElement;
  while (parent && parent !== document.body && parent !== document.documentElement) {
    if (isVerticallyScrollable(parent)) return parent;
    parent = parent.parentElement;
  }
  return el;
}

/**
 * Reusable hook that preserves exact scroll position, row selection/highlight,
 * and keyboard focus across Back navigation and modal open/close cycles.
 *
 * Guarantees:
 * 1. Scroll container (inner overflow-y-auto OR nearest scrollable ancestor like <main>)
 *    stays at the exact scrollTop where the user clicked.
 * 2. Clicked item/row retains highlight + DOM focus (`focus({ preventScroll: true })`).
 * 3. Pressing ArrowDown moves to the row IMMEDIATELY BELOW the clicked item — never jumps to row 0.
 */
export function useListFocusScrollRestore<T>({
  viewKey,
  items,
  getItemKey,
  containerRef,
  controlledSelectedKey,
  onSelectedKeyChange,
  onActivateItem,
  isOverlayOpen = false,
  rowAttr = 'data-erp-row-key',
}: UseListFocusScrollRestoreOptions<T>) {
  const isControlled = controlledSelectedKey !== undefined;
  const savedInitial = getViewState(viewKey);

  const [internalSelectedKey, setInternalSelectedKey] = useState<string | null>(
    savedInitial?.selectedKey ?? null
  );

  const selectedKey = isControlled ? controlledSelectedKey : internalSelectedKey;

  const setSelectedKey = useCallback(
    (next: string | null) => {
      if (isControlled) {
        onSelectedKeyChange?.(next);
      } else {
        setInternalSelectedKey(next);
      }
      saveViewState(viewKey, { selectedKey: next });
    },
    [isControlled, onSelectedKeyChange, viewKey]
  );

  const prevOverlayOpenRef = useRef(isOverlayOpen);
  const restoredForKeyRef = useRef<string | null>(null);
  const viewKeyRef = useRef(viewKey);
  viewKeyRef.current = viewKey;

  // Focus a specific row element without causing the container to jump to top
  const focusRowElement = useCallback(
    (key: string | null, ensureVisible = false) => {
      if (!key || typeof document === 'undefined') return false;
      const root = containerRef.current || document;
      const selector = `[${rowAttr}="${escapeAttrValue(key)}"]`;
      const rowEl = root.querySelector<HTMLElement>(selector);
      if (!rowEl) return false;
      try {
        rowEl.focus({ preventScroll: true });
        if (ensureVisible) {
          rowEl.scrollIntoView({ block: 'nearest' });
        }
        return true;
      } catch {
        return false;
      }
    },
    [containerRef, rowAttr]
  );

  // Restore scrollTop + selectedKey + focus on mount or when viewKey changes
  useLayoutEffect(() => {
    const saved = getViewState(viewKey);
    if (!saved) return;

    if (saved.selectedKey && saved.selectedKey !== selectedKey) {
      if (isControlled) {
        onSelectedKeyChange?.(saved.selectedKey);
      } else {
        setInternalSelectedKey(saved.selectedKey);
      }
    }

    const applyRestore = () => {
      const scroller = resolveScrollElement(containerRef.current);
      if (scroller && saved.scrollTop > 0) {
        scroller.scrollTop = saved.scrollTop;
      }
      if (!isOverlayOpen && saved.selectedKey) {
        focusRowElement(saved.selectedKey, false);
      }
    };

    applyRestore();
    restoredForKeyRef.current = viewKey;

    const rafId = window.requestAnimationFrame(() => {
      applyRestore();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [viewKey]);

  // Restore scrollTop + exact row focus whenever an overlay/modal closes back to this list
  useEffect(() => {
    const wasOpen = prevOverlayOpenRef.current;
    prevOverlayOpenRef.current = isOverlayOpen;
    if (wasOpen && !isOverlayOpen) {
      const saved = getViewState(viewKey);
      const targetKey = selectedKey || saved?.selectedKey || null;
      const scroller = resolveScrollElement(containerRef.current);
      const targetScroll = saved?.scrollTop ?? scroller?.scrollTop ?? 0;

      const rafId = window.requestAnimationFrame(() => {
        const currentScroller = resolveScrollElement(containerRef.current);
        if (currentScroller) {
          currentScroller.scrollTop = targetScroll;
        }
        if (targetKey) {
          focusRowElement(targetKey, false);
        }
      });
      return () => window.cancelAnimationFrame(rafId);
    }
  }, [isOverlayOpen, viewKey, selectedKey, containerRef, focusRowElement]);

  // Passive scroll listener on the resolved scroll container (works even when <main> scrolls)
  useEffect(() => {
    const scroller = resolveScrollElement(containerRef.current);
    if (!scroller) return;
    const onScroll = () => {
      saveViewState(viewKeyRef.current, { scrollTop: scroller.scrollTop });
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [containerRef, viewKey]);

  // Save current scrollTop whenever user scrolls the container
  const handleContainerScroll = useCallback(
    (e: React.UIEvent<HTMLElement>) => {
      saveViewState(viewKeyRef.current, {
        scrollTop: e.currentTarget.scrollTop,
      });
    },
    []
  );

  // Capture scrollTop + clicked row key immediately before opening detail/navigating away
  const captureItemPosition = useCallback(
    (key: string, extra?: Record<string, unknown>) => {
      const scroller = resolveScrollElement(containerRef.current);
      const currentScroll = scroller ? scroller.scrollTop : undefined;
      saveViewState(viewKeyRef.current, {
        selectedKey: key,
        ...(currentScroll !== undefined ? { scrollTop: currentScroll } : {}),
        ...(extra ? { extra } : {}),
      });
      if (isControlled) {
        onSelectedKeyChange?.(key);
      } else {
        setInternalSelectedKey(key);
      }
    },
    [containerRef, isControlled, onSelectedKeyChange]
  );

  // ArrowDown / ArrowUp / Home / End / Enter navigation locked strictly to selectedKey
  const handleListKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      if (isOverlayOpen || items.length === 0) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      const currentIdx = selectedKey
        ? items.findIndex((item) => getItemKey(item) === selectedKey)
        : -1;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const nextIdx = currentIdx < 0 ? 0 : Math.min(items.length - 1, currentIdx + 1);
        const nextKey = getItemKey(items[nextIdx]);
        setSelectedKey(nextKey);
        window.requestAnimationFrame(() => {
          focusRowElement(nextKey, true);
          const scroller = resolveScrollElement(containerRef.current);
          if (scroller) {
            saveViewState(viewKeyRef.current, {
              scrollTop: scroller.scrollTop,
              selectedKey: nextKey,
            });
          }
        });
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        const prevIdx = currentIdx <= 0 ? 0 : currentIdx - 1;
        const prevKey = getItemKey(items[prevIdx]);
        setSelectedKey(prevKey);
        window.requestAnimationFrame(() => {
          focusRowElement(prevKey, true);
          const scroller = resolveScrollElement(containerRef.current);
          if (scroller) {
            saveViewState(viewKeyRef.current, {
              scrollTop: scroller.scrollTop,
              selectedKey: prevKey,
            });
          }
        });
        return;
      }

      if (e.key === 'Home') {
        e.preventDefault();
        const firstKey = getItemKey(items[0]);
        setSelectedKey(firstKey);
        window.requestAnimationFrame(() => focusRowElement(firstKey, true));
        return;
      }

      if (e.key === 'End') {
        e.preventDefault();
        const lastKey = getItemKey(items[items.length - 1]);
        setSelectedKey(lastKey);
        window.requestAnimationFrame(() => focusRowElement(lastKey, true));
        return;
      }

      if (e.key === 'Enter' && onActivateItem && currentIdx >= 0 && currentIdx < items.length) {
        e.preventDefault();
        const item = items[currentIdx];
        const key = getItemKey(item);
        captureItemPosition(key);
        onActivateItem(item, currentIdx);
      }
    },
    [
      isOverlayOpen,
      items,
      selectedKey,
      getItemKey,
      setSelectedKey,
      focusRowElement,
      containerRef,
      onActivateItem,
      captureItemPosition,
    ]
  );

  // Save latest scrollTop on unmount as a final safety net
  useEffect(() => {
    return () => {
      const scroller = resolveScrollElement(containerRef.current);
      if (scroller) {
        saveViewState(viewKeyRef.current, {
          scrollTop: scroller.scrollTop,
        });
      }
    };
  }, [containerRef]);

  return {
    selectedKey,
    setSelectedKey,
    captureItemPosition,
    handleContainerScroll,
    handleListKeyDown,
    focusRowElement,
  };
}
