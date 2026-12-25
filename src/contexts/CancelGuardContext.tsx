import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CancelConfirmDialog } from '../components/CancelConfirmDialog';

interface PendingCancelRequest {
  onProceed: () => void;
  title?: string;
  subtitle?: string;
}

export interface CancelGuardContextValue {
  isConfirmOpen: boolean;
  /**
   * If `isDirty` is false, executes `onProceed()` immediately with ZERO popup.
   * If `isDirty` is true, displays "Do you want to cancel?" (Yes / No).
   */
  confirmCancel: (
    isDirty: boolean,
    onProceed: () => void,
    options?: { title?: string; subtitle?: string }
  ) => void;
}

const CancelGuardContext = createContext<CancelGuardContextValue | null>(null);

export const CancelGuardProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pending, setPending] = useState<PendingCancelRequest | null>(null);
  const pendingRef = useRef<PendingCancelRequest | null>(null);
  pendingRef.current = pending;

  const confirmCancel = useCallback(
    (
      isDirty: boolean,
      onProceed: () => void,
      options?: { title?: string; subtitle?: string }
    ) => {
      if (!isDirty) {
        onProceed();
        return;
      }
      setPending({
        onProceed,
        title: options?.title,
        subtitle: options?.subtitle,
      });
    },
    []
  );

  const handleConfirmYes = useCallback(() => {
    const req = pendingRef.current;
    setPending(null);
    pendingRef.current = null;
    if (req) {
      req.onProceed();
    }
  }, []);

  const handleCancelNo = useCallback(() => {
    setPending(null);
    pendingRef.current = null;
  }, []);

  const value = useMemo<CancelGuardContextValue>(
    () => ({
      isConfirmOpen: Boolean(pending),
      confirmCancel,
    }),
    [pending, confirmCancel]
  );

  return (
    <CancelGuardContext.Provider value={value}>
      {children}
      <CancelConfirmDialog
        isOpen={Boolean(pending)}
        title={pending?.title}
        subtitle={pending?.subtitle}
        onConfirmYes={handleConfirmYes}
        onCancelNo={handleCancelNo}
      />
    </CancelGuardContext.Provider>
  );
};

export function useCancelGuard(): CancelGuardContextValue {
  const ctx = useContext(CancelGuardContext);
  if (!ctx) {
    // Graceful fallback for isolated component tests rendered without Provider
    return {
      isConfirmOpen: false,
      confirmCancel: (isDirty, onProceed) => {
        if (!isDirty) {
          onProceed();
          return;
        }
        onProceed();
      },
    };
  }
  return ctx;
}
