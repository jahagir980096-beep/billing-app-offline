import { useCallback, useEffect, useRef } from 'react';
import { useCancelGuard } from '../contexts/CancelGuardContext';

export interface UseDirtyCloseGuardOptions {
  /** Whether this modal, drawer, or entry sub-form is currently open/active */
  isOpen: boolean;
  /** True only when user has typed, selected, or modified data compared to empty/initial state */
  isDirty: boolean;
  /** Runs immediately when clean, or after user confirms "Yes" when dirty */
  onClose: () => void;
  /** Listen for Escape key while open (default true) */
  enableEscape?: boolean;
  /** Optional subtitle displayed under "Do you want to cancel?" */
  subtitle?: string;
}

/**
 * Reusable hook for modals, drawers, and inline forms across MY ERP SHOP.
 * - Clean (empty/unchanged) -> Back / Cancel / Close (X) / Esc closes immediately with NO popup
 * - Dirty (anything typed/changed) -> shows "Do you want to cancel?" (Yes / No)
 *   - Yes -> closes/cancels
 *   - No -> stays open with all typed data & cursor position intact
 */
export function useDirtyCloseGuard({
  isOpen,
  isDirty,
  onClose,
  enableEscape = true,
  subtitle,
}: UseDirtyCloseGuardOptions) {
  const { confirmCancel, isConfirmOpen } = useCancelGuard();
  const isDirtyRef = useRef(isDirty);
  const onCloseRef = useRef(onClose);
  const isConfirmOpenRef = useRef(isConfirmOpen);
  isDirtyRef.current = isDirty;
  onCloseRef.current = onClose;
  isConfirmOpenRef.current = isConfirmOpen;

  const requestClose = useCallback(() => {
    confirmCancel(isDirtyRef.current, () => onCloseRef.current(), { subtitle });
  }, [confirmCancel, subtitle]);

  useEffect(() => {
    if (!isOpen || !enableEscape || typeof window === 'undefined') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isConfirmOpenRef.current) return;

      e.preventDefault();
      e.stopPropagation();
      confirmCancel(isDirtyRef.current, () => onCloseRef.current(), { subtitle });
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, enableEscape, confirmCancel, subtitle]);

  return { requestClose, isConfirmOpen };
}

/**
 * Utility to check whether any editable field differs from its initial/default snapshot.
 */
export function hasFormSnapshotChanged<T extends Record<string, unknown>>(
  current: T,
  initial: T
): boolean {
  const keys = Object.keys(current) as Array<keyof T>;
  for (const key of keys) {
    const a = current[key];
    const b = initial[key];
    if (typeof a === 'string' && typeof b === 'string') {
      if (a.trim() !== b.trim()) return true;
    } else if (a !== b) {
      return true;
    }
  }
  return false;
}

export { useCancelGuard };
