import React, { useState, useEffect, useRef } from 'react';
import { AlertTriangle, Lock, Eye, EyeOff, ShieldAlert, X, CheckCircle2 } from 'lucide-react';
import type { EmployeeUser } from '../types/erp';
import { erpStore } from '../services/erpStore';

interface StrictCancelRecordModalProps {
  isOpen: boolean;
  recordTypeLabel: string;
  recordReference: string;
  recordSummary?: string;
  currentUser: EmployeeUser;
  onCancelClose: () => void;
  onConfirmedCancel: (payload: { reason: string; password: string; verifiedBy: EmployeeUser }) => Promise<void> | void;
}

/**
 * PART 6 — Cancel & Delete Security Modal:
 * Requires:
 *  1. Typing exact word `CANCEL`
 *  2. Entering a mandatory Cancel Reason
 *  3. Verifying the currently logged-in user's own account password
 * Financial/voucher/store/purchase records are NEVER hard-deleted; they are marked CANCELLED + audit trail.
 */
export const StrictCancelRecordModal: React.FC<StrictCancelRecordModalProps> = ({
  isOpen,
  recordTypeLabel,
  recordReference,
  recordSummary,
  currentUser,
  onCancelClose,
  onConfirmedCancel,
}) => {
  const [confirmText, setConfirmText] = useState('');
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const confirmInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setConfirmText('');
      setReason('');
      setPassword('');
      setShowPassword(false);
      setError('');
      setSubmitting(false);
      setTimeout(() => confirmInputRef.current?.focus(), 60);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isWordMatched = confirmText.trim() === 'CANCEL';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!isWordMatched) {
      setError('कृपया पुष्टि करने के लिए बड़े अक्षरों में CANCEL टाइप करें। (Type CANCEL in uppercase)');
      return;
    }
    if (reason.trim().length < 4) {
      setError('कृपया Cancel करने का स्पष्ट कारण लिखें (कम से कम 4 अक्षर)।');
      return;
    }
    if (!password.trim()) {
      setError('अपना लॉगिन पासवर्ड दर्ज करें। (Enter your account password)');
      return;
    }

    setSubmitting(true);
    try {
      const isValid = erpStore.verifyLoggedInEmployeePassword(currentUser, password);
      if (!isValid) {
        setError('गलत पासवर्ड! केवल लॉगिन किया हुआ यूज़र ही अपने पासवर्ड से Cancel कर सकता है।');
        setSubmitting(false);
        return;
      }

      await onConfirmedCancel({
        reason: reason.trim(),
        password,
        verifiedBy: currentUser,
      });
      setSubmitting(false);
      onCancelClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel प्रक्रिया में त्रुटि आई।');
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="strict-cancel-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="bg-gradient-to-r from-rose-700 to-red-700 px-5 py-4 flex items-center justify-between text-white">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-white/15">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h3 id="strict-cancel-title" className="text-sm font-bold tracking-wide">
                Secure Record Cancellation
              </h3>
              <p className="text-[11px] text-rose-100">
                {recordTypeLabel} • {recordReference}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancelClose}
            className="p-1.5 rounded-lg hover:bg-white/15 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="rounded-xl border border-amber-300/70 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700/60 p-3 flex gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div className="space-y-1">
              <p className="font-semibold">Accounting Safety Policy (Zero Permanent Delete)</p>
              <p className="opacity-90">
                यह रिकॉर्ड Permanent Delete नहीं होगा। इसका Status <strong>CANCELLED</strong> किया जाएगा, Reversal एंट्री दर्ज होगी और आपका नाम + सही समय Audit Log में सुरक्षित रहेगा।
              </p>
              {recordSummary && (
                <p className="pt-1 font-medium text-slate-800 dark:text-slate-200 border-t border-amber-300/50">
                  {recordSummary}
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Step 1: पुष्टि के लिए <span className="text-rose-600 font-mono font-bold">CANCEL</span> टाइप करें *
            </label>
            <div className="relative">
              <input
                ref={confirmInputRef}
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="Type CANCEL"
                autoComplete="off"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm font-mono tracking-wider text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
              {isWordMatched && (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 absolute right-3 top-1/2 -translate-y-1/2" />
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Step 2: Cancel Reason (अनिवार्य कारण) *
            </label>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="उदाहरण: गलत अमाउंट दर्ज हो गया / डुप्लिकेट एंट्री..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Step 3: Account Password ({currentUser.name} • {currentUser.role}) *
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your login password"
                autoComplete="current-password"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 pl-9 pr-10 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                tabIndex={-1}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onCancelClose}
              disabled={submitting}
              className="px-4 py-2 rounded-lg text-xs font-semibold border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Back (Esc)
            </button>
            <button
              type="submit"
              disabled={submitting || !isWordMatched}
              className="px-4 py-2 rounded-lg text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white shadow-sm transition-colors"
            >
              {submitting ? 'Verifying...' : 'Confirm CANCEL Record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
