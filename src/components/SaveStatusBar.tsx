import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  invokeSaveRetry,
  SaveStatusEventDetail,
  subscribeSaveStatus,
  subscribeSaveStatusClear,
  unlockMobileAudio,
} from '../services/notifySave';
import { useLanguage } from '../i18n/LanguageContext';

export const SaveStatusBar: React.FC<{
  onRetrySync?: () => Promise<void> | void;
  hasMobileBottomBar?: boolean;
}> = ({ onRetrySync, hasMobileBottomBar = false }) => {
  const { t } = useLanguage();
  const [status, setStatus] = useState<SaveStatusEventDetail | null>(null);
  const [retrying, setRetrying] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const unlockOnce = () => unlockMobileAudio();
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  useEffect(() => {
    const unsub = subscribeSaveStatus((detail) => {
      // Only show bottom notification when an actual save error/failure occurs
      if (detail.kind !== 'failed') return;
      setStatus(detail);
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      timerRef.current = window.setTimeout(() => {
        setStatus((cur) => (cur?.id === detail.id ? null : cur));
      }, 9000);
    });
    const unsubClear = subscribeSaveStatusClear((id) => {
      setStatus((cur) => {
        if (!cur) return null;
        if (!id || cur.id === id) {
          if (timerRef.current) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
          }
          return null;
        }
        return cur;
      });
    });
    return () => {
      unsub();
      unsubClear();
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  if (!status || status.kind !== 'failed') return null;

  const palette = 'bg-rose-600/90 text-white border-rose-300/60';

  const handleRetry = async () => {
    setRetrying(true);
    try {
      if (status.retryKey && (await invokeSaveRetry(status.retryKey))) {
        return;
      }
      if (onRetrySync) await onRetrySync();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed ${
        hasMobileBottomBar ? 'bottom-[4.5rem] lg:bottom-3' : 'bottom-3'
      } left-1/2 -translate-x-1/2 z-[95] w-[calc(100vw-1.5rem)] max-w-md pointer-events-none no-print`}
    >
      <div
        className={`pointer-events-auto flex items-center justify-between gap-2.5 px-4 py-2.5 rounded-2xl border liquid-glass-toast ${palette}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-black leading-tight truncate">{t(status.message)}</div>
            {status.errorDetail && (
              <div className="text-[10px] opacity-90 truncate">{status.errorDetail}</div>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={retrying}
            onClick={handleRetry}
            className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 text-[11px] font-black flex items-center gap-1"
          >
            <RefreshCw className={`w-3 h-3 ${retrying ? 'animate-spin' : ''}`} />
            {t('Retry')}
          </button>
          <button
            type="button"
            onClick={() => setStatus(null)}
            aria-label={t('Dismiss status')}
            className="p-1 rounded-lg hover:bg-white/20"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
