import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, KeyRound, Lock, X } from 'lucide-react';
import { EmployeeUser } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { useLanguage } from '../i18n/LanguageContext';

export interface EmployeeEditPasswordModalProps {
  isOpen: boolean;
  currentUser: EmployeeUser;
  itemLabel?: string;
  onVerified: () => void;
  onCancel: () => void;
}

/**
 * Mandatory foreground password verification gate for Product Edit Mode (F2 / Edit button).
 * Strictly validates ONLY the currently logged-in employee's own login password
 * via erpStore.verifyLoggedInEmployeePassword(currentUser, password).
 */
export const EmployeeEditPasswordModal: React.FC<EmployeeEditPasswordModalProps> = ({
  isOpen,
  currentUser,
  itemLabel,
  onVerified,
  onCancel,
}) => {
  const { t, dir } = useLanguage();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setPassword('');
    setError(null);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleEsc, true);
    return () => window.removeEventListener('keydown', handleEsc, true);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = password.trim();
    if (!clean) {
      setError(t('Please enter your login password to unlock Edit Mode.'));
      inputRef.current?.focus();
      return;
    }
    const valid = erpStore.verifyLoggedInEmployeePassword(currentUser, clean);
    if (!valid) {
      setError(t('Incorrect password. Enter the currently logged-in employee password.'));
      setPassword('');
      inputRef.current?.focus();
      return;
    }
    setError(null);
    setPassword('');
    onVerified();
  };

  const modalNode = (
    <div
      dir={dir}
      data-modal-layer="employee-edit-password"
      className="fixed inset-0 z-[150] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden text-xs"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70">
          <div className="flex items-center gap-2 min-w-0">
            <KeyRound className="w-4 h-4 text-cyan-600 dark:text-cyan-400 shrink-0" />
            <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
              {t('Verify Employee Password (F2)')}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('Close')}
            className="p-1 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800/70">
            <Lock className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-300 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wide text-cyan-700 dark:text-cyan-300">
                {t('Logged-In Employee')}
              </div>
              <div className="text-xs font-black text-slate-900 dark:text-white truncate">
                {currentUser.name || currentUser.username}
              </div>
            </div>
          </div>

          {itemLabel && (
            <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
              {t('Product')}: <strong className="text-slate-900 dark:text-white">{itemLabel}</strong>
            </p>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('Enter Your Login Password')} *
            </label>
            <input
              ref={inputRef}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder={t('Your employee password...')}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-500"
            />
          </div>

          {error && (
            <div className="flex items-start gap-1.5 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-[11px] font-semibold">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold"
            >
              {t('Cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-black shadow-sm"
            >
              {t('Unlock Edit Mode')}
            </button>
          </div>
        </div>
      </form>
    </div>
  );

  if (typeof document !== 'undefined' && document.body) {
    return createPortal(modalNode, document.body);
  }
  return modalNode;
};
