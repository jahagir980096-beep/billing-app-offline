import React from 'react';

/**
 * Global PC Keyboard Navigation helpers for MY ERP SHOP:
 * - ArrowUp / ArrowDown: move cleanly across list rows, table rows, or vertical cell columns
 * - Tab / Shift+Tab: logical field-to-field focus order without trapping or skipping
 * - Enter: activate selected row or move to next logical cell
 */

export function handleListArrowKeyDown(
  e: React.KeyboardEvent<HTMLElement>,
  currentIndex: number,
  totalCount: number,
  onSelectIndex: (nextIndex: number) => void,
  onActivate?: (index: number) => void
): boolean {
  if (totalCount <= 0) return false;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    const next = currentIndex < 0 ? 0 : Math.min(totalCount - 1, currentIndex + 1);
    onSelectIndex(next);
    return true;
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault();
    const prev = currentIndex <= 0 ? 0 : currentIndex - 1;
    onSelectIndex(prev);
    return true;
  }
  if (e.key === 'Home') {
    e.preventDefault();
    onSelectIndex(0);
    return true;
  }
  if (e.key === 'End') {
    e.preventDefault();
    onSelectIndex(totalCount - 1);
    return true;
  }
  if (e.key === 'Enter' && onActivate && currentIndex >= 0 && currentIndex < totalCount) {
    e.preventDefault();
    onActivate(currentIndex);
    return true;
  }
  return false;
}

/**
 * Moves focus between focusable fields inside a container (e.g. table grid or form)
 * using ArrowUp / ArrowDown across rows while keeping the same column index,
 * or Tab / Shift+Tab smoothly across all enabled controls.
 */
export function focusGridCell(
  container: HTMLElement | null,
  rowIdx: number,
  colKey: string
): boolean {
  if (!container) return false;
  const target = container.querySelector<HTMLElement>(
    `[data-nav-row="${rowIdx}"][data-nav-col="${colKey}"]:not([disabled])`
  );
  if (target) {
    target.focus();
    if (target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'radio') {
      target.select();
    }
    return true;
  }
  return false;
}

/**
 * Global keyboard handler for tables/lists marked with `data-erp-nav-list="true"`
 * and rows marked with `data-erp-nav-row="true"`.
 * Allows ArrowUp / ArrowDown traversal seamlessly on any screen without interfering with text inputs.
 */
export function attachGlobalRowKeyboardNavigation(): () => void {
  if (typeof window === 'undefined') return () => {};

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const active = document.activeElement as HTMLElement | null;
    if (!active) return;

    // Do not hijack ArrowUp/Down inside <select>, <textarea>, or comboboxes
    const tag = active.tagName.toLowerCase();
    if (tag === 'select' || tag === 'textarea') return;
    if (active.getAttribute('role') === 'combobox') return;

    // If focused inside an input with data-nav-row + data-nav-col, move vertically to the same column
    const navRow = active.getAttribute('data-nav-row');
    const navCol = active.getAttribute('data-nav-col');
    if (navRow !== null && navCol !== null) {
      const currentRow = Number(navRow);
      if (!Number.isNaN(currentRow)) {
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const container = active.closest('table, [data-erp-nav-grid="true"]') as HTMLElement | null;
        if (focusGridCell(container, currentRow + delta, navCol)) {
          e.preventDefault();
          return;
        }
      }
    }

    // If focused on a selectable table row or list button inside a table/list
    const rowEl = active.closest('tr[tabindex], [data-erp-nav-row="true"]') as HTMLElement | null;
    if (!rowEl) return;
    const listRoot = rowEl.closest('tbody, [data-erp-nav-list="true"]') as HTMLElement | null;
    if (!listRoot) return;

    const rows = Array.from(
      listRoot.querySelectorAll<HTMLElement>(':scope > tr[tabindex], [data-erp-nav-row="true"]')
    ).filter((el) => el.offsetParent !== null && !el.hasAttribute('disabled'));

    const idx = rows.indexOf(rowEl);
    if (idx === -1) return;

    const nextIdx = e.key === 'ArrowDown' ? Math.min(rows.length - 1, idx + 1) : Math.max(0, idx - 1);
    if (nextIdx !== idx && rows[nextIdx]) {
      e.preventDefault();
      rows[nextIdx].focus();
      rows[nextIdx].scrollIntoView({ block: 'nearest' });
    }
  };

  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
