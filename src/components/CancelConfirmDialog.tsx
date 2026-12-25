import React, { useEffect, useRef, useState } from 'react';
import { playTone } from '../services/notifySave';
import { createPortal } from 'react-dom';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

export interface CancelConfirmDialogProps {
  isOpen: boolean;
  onConfirmYes: () => void;
  onCancelNo: () => void;
  title?: string;
  subtitle?: string;
}

interface SavedCursorSnapshot {
  element: HTMLElement | null;
  selectionStart: number | null;
  selectionEnd: number | null;
  selectionDirection: 'forward' | 'backward' | 'none' | null;
}

function captureActiveElementCursor(): SavedCursorSnapshot {
  if (typeof document === 'undefined') {
    return { element: null, selectionStart: null, selectionEnd: null, selectionDirection: null };
  }
  const el = document.activeElement as HTMLElement | null;
  if (!el || el === document.body) {
    return { element: null, selectionStart: null, selectionEnd: null, selectionDirection: null };
  }
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    let selectionStart: number | null = null;
    let selectionEnd: number | null = null;
    let selectionDirection: 'forward' | 'backward' | 'none' | null = null;
    try {
      selectionStart = el.selectionStart;
      selectionEnd = el.selectionEnd;
      selectionDirection = el.selectionDirection;
    } catch {
      // Input types like number/date may not expose selectionStart
    }
    return { element: el, selectionStart, selectionEnd, selectionDirection };
  }
  return { element: el, selectionStart: null, selectionEnd: null, selectionDirection: null };
}

function restoreActiveElementCursor(snapshot: SavedCursorSnapshot | null) {
  if (!snapshot?.element) return;
  const el = snapshot.element;
  if (!el.isConnected) return;
  try {
    el.focus({ preventScroll: true });
    if (
      (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
      snapshot.selectionStart !== null &&
      snapshot.selectionEnd !== null
    ) {
      el.setSelectionRange(
        snapshot.selectionStart,
        snapshot.selectionEnd,
        snapshot.selectionDirection || 'none'
      );
    }
  } catch {
    // Ignore focus/selection errors on detached or unsupported inputs
  }
}

/**
 * Unified MY ERP SHOP "Do you want to cancel?" (Yes / No) Confirmation Dialog.
 *
 * Keyboard rules:
 * - Default focus: "Yes" button with clear visual highlight ring
 * - Enter / Y: Yes (confirm cancel)
 * - Escape / N: No (stay on screen, restore exact previous input focus & cursor)
 * - ArrowLeft / ArrowRight / Tab: move focus highlight cleanly between Yes and No
 */
export const CancelConfirmDialog: React.FC<CancelConfirmDialogProps> = ({
  isOpen,
  onConfirmYes,
  onCancelNo,
  title,
  subtitle,
}) => {
  const { t, dir } = useLanguage();
  const yesBtnRef = useRef<HTMLButtonElement | null>(null);
  const noBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevCursorRef = useRef<SavedCursorSnapshot | null>(null);
  const actionFiredRef = useRef(false);
  const [focusedBtn, setFocusedBtn] = useState<'yes' | 'no'>('yes');

  const onConfirmYesRef = useRef(onConfirmYes);
  const onCancelNoRef = useRef(onCancelNo);
  onConfirmYesRef.current = onConfirmYes;
  onCancelNoRef.current = onCancelNo;

  const handleStayNo = () => {
    if (actionFiredRef.current) return;
    actionFiredRef.current = true;
    const snapshot = prevCursorRef.current;
    prevCursorRef.current = null;
    onCancelNoRef.current();
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => restoreActiveElementCursor(snapshot));
    }
  };

  const handleConfirmYes = () => {
    if (actionFiredRef.current) return;
    actionFiredRef.current = true;
    prevCursorRef.current = null;
    playTone('cancel');
    onConfirmYesRef.current();
  };

  useEffect(() => {
    if (!isOpen) {
      actionFiredRef.current = false;
      return;
    }
    actionFiredRef.current = false;
    prevCursorRef.current = captureActiveElementCursor();
    setFocusedBtn('yes');

    const rafId = window.requestAnimationFrame(() => {
      yesBtnRef.current?.focus({ preventScroll: true });
    });

    const handleCaptureKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key;
      const lower = key.toLowerCase();

      if (key === 'Escape' || lower === 'n') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        handleStayNo();
        return;
      }

      if (lower === 'y') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        handleConfirmYes();
        return;
      }

      if (key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (document.activeElement === noBtnRef.current) {
          handleStayNo();
        } else {
          handleConfirmYes();
        }
        return;
      }

      if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setFocusedBtn((prev) => {
          const next = prev === 'yes' ? 'no' : 'yes';
          if (next === 'yes') {
            yesBtnRef.current?.focus({ preventScroll: true });
          } else {
            noBtnRef.current?.focus({ preventScroll: true });
          }
          return next;
        });
      }
    };

    window.addEventListener('keydown', handleCaptureKeyDown, true);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', handleCaptureKeyDown, true);
    };
  }, [isOpen]);

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      dir={dir}
      data-erp-cancel-confirm-dialog="true"
      className="fixed inset-0 z-[250] bg-slate-950/60 liquid-glass-backdrop flex items-center justify-center p-4 no-print"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          handleStayNo();
        }
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="erp-cancel-confirm-title"
        className="liquid-glass-modal border border-slate-200/80 dark:border-slate-700/70 rounded-2xl w-fit min-w-[260px] max-w-[min(92vw,360px)] max-h-[85dvh] overflow-y-auto p-5 text-center"
      >
        <div className="w-11 h-11 rounded-full bg-amber-100/90 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto mb-3">
          <AlertTriangle className="w-5 h-5" />
        </div>
        <h3
          id="erp-cancel-confirm-title"
          className="text-base font-black text-slate-900 dark:text-white mb-1.5"
        >
          {title || t('Do you want to cancel?')}
        </h3>
        {subtitle && (
          <p className="text-xs text-slate-600 dark:text-slate-400 mb-3.5 leading-relaxed">
            {subtitle}
          </p>
        )}
        <div className={`flex flex-wrap items-center gap-2.5 justify-center ${subtitle ? 'mt-2' : 'mt-4'}`}>
          <button
            ref={yesBtnRef}
            type="button"
            data-cancel-dialog-btn="yes"
            onFocus={() => setFocusedBtn('yes')}
            onClick={handleConfirmYes}
            className={`inline-flex items-center justify-center whitespace-nowrap min-w-[116px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black text-xs shadow-md shadow-rose-600/20 liquid-glass-btn-press outline-none ${
              focusedBtn === 'yes'
                ? 'ring-2 ring-rose-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900 scale-[1.02]'
                : 'opacity-90'
            }`}
          >
            {t('Yes')} <span className="ms-1 text-[10px] opacity-80 font-mono">(Y / Enter)</span>
          </button>
          <button
            ref={noBtnRef}
            type="button"
            data-cancel-dialog-btn="no"
            onFocus={() => setFocusedBtn('no')}
            onClick={handleStayNo}
            className={`inline-flex items-center justify-center whitespace-nowrap min-w-[116px] px-4 py-2.5 rounded-xl border-2 border-slate-300 dark:border-slate-600 liquid-glass-control text-slate-800 dark:text-slate-100 font-black text-xs liquid-glass-btn-press outline-none ${
              focusedBtn === 'no'
                ? 'ring-2 ring-cyan-500 ring-offset-2 ring-offset-white dark:ring-offset-slate-900 scale-[1.02]'
                : ''
            }`}
          >
            {t('No')} <span className="ms-1 text-[10px] opacity-75 font-mono">(N / Esc)</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
