import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  Trash2,
  X,
  Loader2,
  Info,
} from 'lucide-react';
import { DependencyCheckResult, EmployeeUser } from '../types/erp';
import { checkAdminConfirmLockout } from '../services/security';
import { verifyAdminPasswordSecurely } from '../services/staffAuthService';
import { erpStore } from '../services/erpStore';

export interface AdminPasswordConfirmModalProps {
  isOpen: boolean;
  title: string;
  subtitle: string;
  targetLabel: string;
  confirmButtonLabel?: string;
  currentUser: EmployeeUser;
  requireSuperAdmin?: boolean;
  dependencyCheck: DependencyCheckResult;
  onClose: () => void;
  onConfirmed: (meta: { reason: string; ipAddress: string }) => Promise<void> | void;
}

export const AdminPasswordConfirmModal: React.FC<AdminPasswordConfirmModalProps> = ({
  isOpen,
  title,
  subtitle,
  targetLabel,
  confirmButtonLabel = 'Verify Password & Soft-Delete',
  currentUser,
  requireSuperAdmin = false,
  dependencyCheck,
  onClose,
  onConfirmed,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lockSeconds, setLockSeconds] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setPassword('');
    setShowPassword(false);
    setReason('');
    setErrorMsg(null);
    setBusy(false);

    const tickLock = () => {
      const st = checkAdminConfirmLockout();
      setLockSeconds(st.locked ? st.remainingSeconds : 0);
    };
    tickLock();
    const interval = setInterval(tickLock, 1000);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearInterval(interval);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const isBlocked = !dependencyCheck.allowed || dependencyCheck.blockers.length > 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || isBlocked || lockSeconds > 0) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const verification = await verifyAdminPasswordSecurely({
        currentUser,
        password,
        requireSuperAdmin,
        resolveLatestAdminRecord: (uid) => erpStore.employees.find((emp) => emp.id === uid),
      });

      if (!verification.verified) {
        setErrorMsg(verification.error || 'Admin password verification failed.');
        if (verification.locked && verification.remainingSeconds) {
          setLockSeconds(verification.remainingSeconds);
        }
        return;
      }

      await onConfirmed({
        reason: reason.trim() || 'Archived via Admin Password Confirmation',
        ipAddress: verification.ipAddress,
      });
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to complete confirmed action.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-confirm-modal-title"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-rose-50/70 dark:bg-rose-950/30">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0 mt-0.5">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="admin-confirm-modal-title"
                className="text-sm font-black text-slate-900 dark:text-white"
              >
                {title}
              </h3>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {/* Target Banner */}
          <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                Target Record (Safe Soft-Delete Only)
              </span>
              <span className="text-sm font-black text-slate-900 dark:text-white">{targetLabel}</span>
            </div>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                isBlocked
                  ? 'bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300'
                  : 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {isBlocked ? 'Dependencies Blocked' : 'Ready for Archival'}
            </span>
          </div>

          {/* Dependency Checks */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
              Automated ERP Dependency Verification
            </div>

            {isBlocked ? (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 space-y-1.5">
                <div className="font-black text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Action Blocked — Resolve These Dependencies First:
                </div>
                <ul className="list-disc pl-5 space-y-1 text-[11px] text-rose-700 dark:text-rose-200">
                  {dependencyCheck.blockers.map((reasonText, idx) => (
                    <li key={idx}>{reasonText}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-[11px] flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                All operational dependency checks passed. Safe soft-delete will archive this record without losing history or printer settings.
              </div>
            )}

            {dependencyCheck.warnings.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 space-y-1 text-[11px] text-amber-800 dark:text-amber-200">
                {dependencyCheck.warnings.map((w, idx) => (
                  <div key={idx} className="flex items-start gap-1.5">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Admin Password Verification Input (only enabled when dependencies pass) */}
          {!isBlocked && (
            <>
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Archival / Audit Reason (Optional)
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Branch closed permanently / Employee resigned"
                  maxLength={180}
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 px-3 py-2 text-slate-900 dark:text-white outline-none focus:border-rose-500"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-rose-500" />
                  Confirm Current Admin Password ({currentUser.name}) *
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoFocus
                    autoComplete="current-password"
                    disabled={busy || lockSeconds > 0}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your Admin password to authorize"
                    className="w-full rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-rose-500 pl-3.5 pr-10 py-2.5 text-slate-900 dark:text-white font-mono outline-none disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-1">
                  Verified securely with role check, Firebase re-authentication (when active), rate limiting, and immutable audit logging.
                </p>
              </div>
            </>
          )}

          {lockSeconds > 0 && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 font-bold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Security Lockout Active: Please wait {lockSeconds}s before retrying.</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || isBlocked || lockSeconds > 0 || !password.trim()}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black flex items-center gap-1.5 shadow transition"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              <span>{busy ? 'Verifying...' : confirmButtonLabel}</span>
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
};
