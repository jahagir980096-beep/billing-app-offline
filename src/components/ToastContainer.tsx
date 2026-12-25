import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, CheckCircle2, ExternalLink, X } from 'lucide-react';
import { DailyCashVoucher, EmployeeUser, ModuleId, StaffNotification } from '../types/erp';
import { isSuperAdmin } from '../services/security';
import { erpStore } from '../services/erpStore';
import { useLanguage } from '../i18n/LanguageContext';
import { formatNotificationText, formatNotificationTitle } from '../utils/notificationFormatter';
import { OfficialCashVoucherModal } from './OfficialCashVoucherModal';
import {
  buildNotificationDeepLinkId,
  findAuthorizedCashVoucherForNotification,
  isCashVoucherNotification,
  resolveNotificationNavigationTarget,
} from '../utils/notificationRouting';

interface ToastItem {
  id: string;
  kind: 'saved' | 'alert';
  title: string;
  message?: string;
  targetModule?: ModuleId;
  targetRecordId?: string;
  notif?: StaffNotification;
  createdAt: number;
}

interface ToastContainerProps {
  currentUser: EmployeeUser | null;
  scopeUser?: EmployeeUser | null;
  portalRole?: 'supervisor' | 'driver' | null;
  onNavigate?: (moduleId: ModuleId) => void;
  hasMobileBottomBar?: boolean;
}

function isNotificationRelevant(
  n: StaffNotification,
  user: EmployeeUser | null,
  scopeUser?: EmployeeUser | null,
  portalRole?: 'supervisor' | 'driver' | null
): boolean {
  const effectiveUser = scopeUser || user;
  if (!effectiveUser) return false;
  if (!erpStore.isNotificationRelevantToUser(n, effectiveUser)) return false;

  if (portalRole && isSuperAdmin(effectiveUser.role)) {
    if (!n.targetRoles?.includes(portalRole)) return false;
  }

  // When Super Admin is inside a specific Branch workspace, never pop up alerts from other branches
  if (isSuperAdmin(effectiveUser.role) && !portalRole) {
    const activeScopedBranch =
      erpStore.openedBranchId ||
      (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL' ? erpStore.activeBranchId : null);
    if (activeScopedBranch && !erpStore.notificationMatchesBranch(n, activeScopedBranch)) {
      return false;
    }
  }
  return true;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({
  currentUser,
  scopeUser,
  portalRole = null,
  onNavigate,
  hasMobileBottomBar = false,
}) => {
  const { language, t, isRtl } = useLanguage();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [previewVoucher, setPreviewVoucher] = useState<DailyCashVoucher | null>(null);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((item: Omit<ToastItem, 'id' | 'createdAt'>, durationMs = 4500) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ ...item, id, createdAt: Date.now() }, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, durationMs);
  }, []);

  useEffect(() => {
    const handleRealtimeNotif = (evt: Event) => {
      const n = (evt as CustomEvent<StaffNotification>).detail;
      if (!n || !isNotificationRelevant(n, currentUser, scopeUser, portalRole)) return;
      if (erpStore.isNotificationReadByUser(n, currentUser)) return;
      pushToast(
        {
          kind: 'alert',
          title: formatNotificationTitle(n.activityName || n.title || 'New ERP Notification', language),
          message: formatNotificationText(n.message, language),
          targetModule: n.targetModule,
          targetRecordId: buildNotificationDeepLinkId(n),
          notif: n,
        },
        5500
      );
    };

    const handleActionToast = (evt: Event) => {
      const detail = (evt as CustomEvent<{ kind?: 'saved' | 'alert'; title: string; message?: string }>).detail;
      if (!detail || !detail.title) return;
      pushToast(
        {
          kind: detail.kind || 'saved',
          title: detail.title,
          message: detail.message,
        },
        5000
      );
    };

    window.addEventListener('erp:realtime-notif', handleRealtimeNotif);
    window.addEventListener('erp:action-toast', handleActionToast);
    return () => {
      window.removeEventListener('erp:realtime-notif', handleRealtimeNotif);
      window.removeEventListener('erp:action-toast', handleActionToast);
    };
  }, [currentUser, scopeUser, portalRole, language, pushToast]);

  const portalRoot = typeof document !== 'undefined' ? document.body : null;

  return (
    <>
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className={`fixed ${
            hasMobileBottomBar ? 'bottom-20 sm:bottom-auto sm:top-16' : 'bottom-4 sm:bottom-auto sm:top-16'
          } ${isRtl ? 'left-2 sm:left-4' : 'right-2 sm:right-4'} z-[90] flex flex-col gap-2 w-[calc(100vw-1rem)] max-w-[320px] sm:max-w-[360px] pointer-events-none`}
        >
          {toasts.map((toast) => {
            const effectiveUser = currentUser;
            const navTarget =
              effectiveUser && toast.notif
                ? resolveNotificationNavigationTarget(toast.notif, effectiveUser, portalRole)
                : null;
            const isVoucherToast = Boolean(toast.notif && isCashVoucherNotification(toast.notif));
            const canOpen = Boolean(
              effectiveUser &&
                (isVoucherToast || (navTarget && (onNavigate || portalRole === 'supervisor' || portalRole === 'driver')))
            );

            return (
              <div
                key={toast.id}
                className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-2xl border liquid-glass-toast ${
                  toast.kind === 'saved'
                    ? 'bg-emerald-950/82 dark:bg-emerald-950/86 border-emerald-400/50 text-emerald-50'
                    : 'bg-slate-900/84 dark:bg-slate-900/88 border-cyan-400/50 text-slate-50'
                }`}
              >
                {toast.kind === 'saved' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <Bell className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-xs font-black leading-tight break-words">{t(toast.title)}</div>
                  {toast.message && (
                    <p className="text-[11px] text-slate-300 mt-0.5 leading-snug line-clamp-2 break-words">
                      {toast.message}
                    </p>
                  )}
                  {canOpen && toast.notif && effectiveUser && (
                    <button
                      type="button"
                      onClick={() => {
                        void erpStore.markNotificationRead(toast.notif!.id, effectiveUser.name, effectiveUser.id).catch(() => {});
                        const matchedVoucher = findAuthorizedCashVoucherForNotification(toast.notif!, effectiveUser);
                        if (matchedVoucher) {
                          setPreviewVoucher(matchedVoucher);
                          dismiss(toast.id);
                          return;
                        }
                        if (navTarget) {
                          erpStore.setPendingDeepLink(navTarget.moduleId, navTarget.recordId);
                          onNavigate?.(navTarget.moduleId);
                        }
                        dismiss(toast.id);
                      }}
                      className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-cyan-300 hover:text-cyan-200"
                    >
                      <ExternalLink className="w-3 h-3" /> {isVoucherToast ? t('Open Voucher') : t('Open Module')}
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(toast.id)}
                  aria-label={t('Close notification')}
                  className="p-0.5 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {previewVoucher && currentUser && portalRoot && createPortal(
        <OfficialCashVoucherModal
          voucher={previewVoucher}
          settings={erpStore.settings}
          branch={
            erpStore.branches.find(
              (b) =>
                erpStore.resolveCanonicalBranchId(b.id) ===
                erpStore.resolveCanonicalBranchId(previewVoucher.branchId)
            ) || null
          }
          currentUser={currentUser}
          initialTemplate="official_bilingual"
          onClose={() => setPreviewVoucher(null)}
        />,
        portalRoot
      )}
    </>
  );
};
