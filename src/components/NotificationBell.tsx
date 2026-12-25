import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  Check,
  CheckCheck,
  X,
  AlertTriangle,
  ExternalLink,
  History,
  DollarSign,
  Truck,
  PackageCheck,
  Clock,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { DailyCashVoucher, EmployeeUser, ModuleId, StaffNotification } from '../types/erp';
import { isAdminRole, isSuperAdmin } from '../services/security';
import { formatQatarDateTime } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { formatNotificationText, formatNotificationTitle } from '../utils/notificationFormatter';
import { OfficialCashVoucherModal } from './OfficialCashVoucherModal';
import {
  findAuthorizedCashVoucherForNotification,
  isCashVoucherNotification,
  isModuleNavigationAuthorized,
  resolveNotificationNavigationTarget,
} from '../utils/notificationRouting';

interface NotificationBellProps {
  currentUser: EmployeeUser;
  onNavigate?: (moduleId: ModuleId) => void;
}

type NotifActionType = 'accept' | 'reject' | 'collect' | 'receive_payment' | 'confirm' | 'cancel';

export const NotificationBell: React.FC<NotificationBellProps> = ({ currentUser, onNavigate }) => {
  const { language, t, isRtl } = useLanguage();
  const [, setTick] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'unread' | 'pending' | 'acted'>('all');
  const [adminBranchFilter, setAdminBranchFilter] = useState<string>('ALL');
  const [confirmState, setConfirmState] = useState<{
    notif: StaffNotification;
    action: NotifActionType;
  } | null>(null);
  const [reasonInput, setReasonInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [previewVoucher, setPreviewVoucher] = useState<DailyCashVoucher | null>(null);
  const bellButtonRef = useRef<HTMLButtonElement | null>(null);
  const [panelPos, setPanelPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  }>({ top: 56, left: 8, width: 420, maxHeight: 540 });

  const recomputePanelPosition = useCallback(() => {
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = vw >= 640 ? 12 : 8;
    const width = Math.min(440, Math.max(280, vw - margin * 2));
    const rect = bellButtonRef.current?.getBoundingClientRect();

    let left = isRtl ? margin : vw - width - margin;
    let top = 56;
    if (rect) {
      left = isRtl ? rect.left : rect.right - width;
      top = rect.bottom + 8;
    }
    left = Math.max(margin, Math.min(left, vw - width - margin));
    const maxTop = Math.max(margin, vh - 260);
    top = Math.max(margin, Math.min(top, maxTop));
    const maxHeight = Math.max(240, Math.min(620, vh - top - margin));

    setPanelPos({ top, left, width, maxHeight });
  }, [isRtl]);

  useEffect(() => {
    const unsub = erpStore.subscribe(() => setTick((t) => t + 1));
    return () => unsub();
  }, []);

  useLayoutEffect(() => {
    if (!isOpen) return;
    recomputePanelPosition();
    const handleReposition = () => recomputePanelPosition();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, recomputePanelPosition]);

  const isSuper = isSuperAdmin(currentUser.role);
  const lockedWorkspaceBranchId = isSuper
    ? erpStore.openedBranchId || (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL' ? erpStore.activeBranchId : null)
    : null;
  const effectiveBranchFilterId = lockedWorkspaceBranchId || (isSuper && adminBranchFilter !== 'ALL' ? adminBranchFilter : null);
  const activeBranchOptions = useMemo(
    () => erpStore.branches.filter((b) => !b.isDeleted && b.status !== 'inactive'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [erpStore.branches, erpStore.storeVersion]
  );
  const notifications = erpStore.getNotificationsForUser(currentUser, {
    branchId: effectiveBranchFilterId,
  });
  const isRead = useCallback(
    (n: StaffNotification) => erpStore.isNotificationReadByUser(n, currentUser),
    [currentUser]
  );
  const unreadCount = useMemo(() => notifications.filter((n) => !isRead(n)).length, [notifications, isRead]);
  const pendingApprovalList = useMemo(
    () => notifications.filter((n) => erpStore.canUserActOnNotification(n, currentUser)),
    [notifications, currentUser]
  );
  const pendingCount = pendingApprovalList.length;
  const bellBadgeCount = useMemo(
    () =>
      notifications.filter(
        (n) => !isRead(n) || erpStore.canUserActOnNotification(n, currentUser)
      ).length,
    [notifications, currentUser, isRead]
  );

  const [dropdownTab, setDropdownTab] = useState<'all' | 'pending' | 'unread'>('all');

  // Prioritize actionable Pending Approvals first in 'all' view so they are never buried below 20 info alerts
  const dropdownList = useMemo(() => {
    if (dropdownTab === 'pending') return pendingApprovalList;
    if (dropdownTab === 'unread') return notifications.filter((n) => !isRead(n));
    const pendingIds = new Set(pendingApprovalList.map((n) => n.id));
    const rest = notifications.filter((n) => !pendingIds.has(n.id));
    return [...pendingApprovalList, ...rest];
  }, [notifications, pendingApprovalList, dropdownTab, isRead]);

  const filteredList = useMemo(() => {
    if (filterTab === 'unread') return notifications.filter((n) => !isRead(n));
    if (filterTab === 'pending') {
      return notifications.filter((n) => erpStore.canUserActOnNotification(n, currentUser));
    }
    if (filterTab === 'acted') {
      return notifications.filter((n) => n.actionStatus && n.actionStatus !== 'pending');
    }
    return notifications;
  }, [notifications, filterTab, currentUser, isRead]);

  const isApprovalNotification = (n: StaffNotification) =>
    [
      'daily_cash_closing',
      'staff_creation',
      'branch_creation',
      'stock_checking',
      'stock_shortage_bill',
      'password_request',
    ].includes(n.type);

  const getCategoryTag = (n: StaffNotification): { label: string; cls: string } => {
    switch (n.type) {
      case 'daily_cash_closing':
        return { label: t('Closing'), cls: 'bg-purple-100 dark:bg-purple-500/20 text-purple-800 dark:text-purple-300' };
      case 'staff_creation':
        return { label: n.targetRoleLabel || t('New Staff'), cls: 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-800 dark:text-indigo-300' };
      case 'branch_creation':
        return { label: t('New Branch'), cls: 'bg-teal-100 dark:bg-teal-500/20 text-teal-800 dark:text-teal-300' };
      case 'stock_checking':
      case 'stock_shortage_bill':
        return { label: t('Stock Check'), cls: 'bg-orange-100 dark:bg-orange-500/20 text-orange-800 dark:text-orange-300' };
      case 'driver_collection':
      case 'driver_cash_collected':
      case 'collection_dispute':
        return { label: t('Driver Cash'), cls: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300' };
      case 'driver_cash_submitted':
        return { label: t('Handover'), cls: 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300' };
      case 'supervisor_cash_confirmed':
        return { label: t('Cash Approved'), cls: 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300' };
      case 'warranty_collection':
        return { label: t('Warranty'), cls: 'bg-violet-100 dark:bg-violet-500/20 text-violet-800 dark:text-violet-300' };
      case 'password_request':
      case 'password_change':
      case 'branch_security':
        return { label: t('Security'), cls: 'bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300' };
      default:
        return { label: t('Alert'), cls: 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200' };
    }
  };

  const getContextMetaItems = (n: StaffNotification): { label: string; value: string }[] => {
    if (n.metaItems && n.metaItems.length > 0) return n.metaItems.slice(0, 4);
    const resolvedBranchName =
      n.branchName ||
      n.fromBranchName ||
      (n.branchId ? erpStore.getBranchName(n.branchId) : '');
    if (n.type === 'daily_cash_closing') {
      const linkedClosing = n.targetRecordId
        ? erpStore.dailyCashRecords.find((r) => r.id === n.targetRecordId)
        : undefined;
      const fallbackAmount =
        typeof n.amount === 'number'
          ? n.amount
          : linkedClosing
          ? (typeof linkedClosing.actualCountedCash === 'number'
              ? linkedClosing.actualCountedCash
              : linkedClosing.expectedClosingCash)
          : undefined;
      const fallbackPeriod =
        n.transactionNumber ||
        (linkedClosing
          ? [linkedClosing.date, linkedClosing.shiftLabel || linkedClosing.shiftSlot || linkedClosing.closingCategory]
              .filter(Boolean)
              .join(' · ')
          : '');
      const fallbackClosedBy =
        n.employeeName ||
        n.userName ||
        linkedClosing?.closedBy ||
        linkedClosing?.approvedBy ||
        n.actionBy ||
        (n as any).actorName ||
        '';
      return [
        { label: t('Branch'), value: resolvedBranchName || linkedClosing?.branchName || '-' },
        { label: t('Cash Counted'), value: typeof fallbackAmount === 'number' ? `QAR ${fallbackAmount.toFixed(2)}` : '-' },
        { label: t('Period / Shift'), value: fallbackPeriod || '-' },
        { label: t('Closed By'), value: fallbackClosedBy || '-' },
      ];
    }
    if (n.type === 'staff_creation') {
      return [
        { label: t('Name'), value: n.employeeName || n.userName || '-' },
        { label: t('Role'), value: n.targetRoleLabel || '-' },
        { label: t('Branch'), value: resolvedBranchName || '-' },
        { label: t('Code / ID'), value: n.transactionNumber || '-' },
      ];
    }
    if (n.type === 'branch_creation') {
      return [
        { label: t('Branch'), value: resolvedBranchName || '-' },
        { label: t('Branch Code'), value: n.branchCode || n.transactionNumber || '-' },
        { label: t('Created By'), value: n.employeeName || n.userName || '-' },
        { label: t('Status'), value: n.currentStatus || '-' },
      ];
    }
    return [
      { label: t('Branch'), value: resolvedBranchName || '-' },
      { label: t('Amount'), value: typeof n.amount === 'number' ? `QAR ${n.amount.toFixed(2)}` : '-' },
      { label: t('Reference'), value: n.transactionNumber || '-' },
      { label: t('Staff'), value: n.employeeName || n.userName || n.actionBy || '-' },
    ];
  };

  const actionLabel = (action: NotifActionType, notif?: StaffNotification) => {
    switch (action) {
      case 'accept':
        return notif && isApprovalNotification(notif) ? t('Approve') : t('Accept');
      case 'reject':
        return t('Reject');
      case 'collect':
        return t('Collect');
      case 'receive_payment':
        return t('Receive Payment');
      case 'confirm':
        return notif?.type === 'driver_collection' ? t('Approve Cash') : t('Confirm');
      case 'cancel':
        return t('Cancel');
    }
  };

  const actionButtonClass = (action: NotifActionType) => {
    switch (action) {
      case 'accept':
      case 'confirm':
        return 'bg-emerald-600 hover:bg-emerald-500 text-white';
      case 'reject':
        return 'bg-rose-600 hover:bg-rose-500 text-white';
      case 'collect':
      case 'receive_payment':
        return 'bg-cyan-600 hover:bg-cyan-500 text-white';
      case 'cancel':
        return 'bg-slate-600 hover:bg-slate-500 text-white';
    }
  };

  const isNavigationAuthorized = (moduleId: ModuleId): boolean =>
    isModuleNavigationAuthorized(moduleId, currentUser);

  const handleOpenRelated = async (n: StaffNotification) => {
    if (!isRead(n)) {
      await erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id).catch(() => {});
    }

    // 1. If this notification refers to an issued Branch Cash Voucher (e.g. CV-2026-0003), open the Official Cash Voucher modal directly
    const matchedVoucher = findAuthorizedCashVoucherForNotification(n, currentUser);
    if (matchedVoucher) {
      setIsOpen(false);
      setHistoryOpen(false);
      setPreviewVoucher(matchedVoucher);
      return;
    }

    // 2. Resolve exact authorized module & deep-link target for the user's role
    const target = resolveNotificationNavigationTarget(n, currentUser);
    if (target && onNavigate) {
      if (!isNavigationAuthorized(target.moduleId)) {
        setFeedback({ type: 'err', text: `${t('Access Restricted')}: ${t('your role cannot open this module.')}` });
        return;
      }
      erpStore.setPendingDeepLink(target.moduleId, target.recordId);
      onNavigate(target.moduleId);
      setIsOpen(false);
      setHistoryOpen(false);
      return;
    }

    if (n.targetModule && !isNavigationAuthorized(n.targetModule)) {
      setFeedback({ type: 'err', text: `${t('Access Restricted')}: ${t('your role cannot open this module.')}` });
    }
  };

  const handleTriggerAction = (n: StaffNotification, action: NotifActionType) => {
    setFeedback(null);
    setReasonInput('');
    setConfirmState({ notif: n, action });
  };

  const handleExecuteConfirmedAction = async () => {
    if (!confirmState) return;
    const { notif, action } = confirmState;
    if (action === 'reject' && !reasonInput.trim()) {
      setFeedback({ type: 'err', text: t('A rejection reason is mandatory.') });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const msg = await erpStore.executeNotificationAction(notif.id, action, currentUser, reasonInput.trim());
      setConfirmState(null);
      setReasonInput('');
      setFeedback({ type: 'ok', text: msg });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || t('Action could not be completed.') });
    } finally {
      setBusy(false);
    }
  };

  const renderCard = (n: StaffNotification) => {
    const canAct = erpStore.canUserActOnNotification(n, currentUser);
    const isPendingAction = canAct;
    const notifRead = isRead(n);
    const catTag = getCategoryTag(n);
    const metaCells = getContextMetaItems(n);

    return (
      <div
        key={n.id}
        className={`p-3 rounded-xl border transition ${
          isPendingAction
            ? 'bg-amber-50/80 dark:bg-amber-950/25 border-amber-300 dark:border-amber-700/70 shadow-sm'
            : notifRead
            ? 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700/70'
            : 'bg-cyan-50/70 dark:bg-cyan-950/30 border-cyan-300 dark:border-cyan-700/60 shadow-sm'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {!notifRead && <span className="w-2 h-2 rounded-full bg-cyan-500 shrink-0" />}
              <span className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${catTag.cls}`}>
                {catTag.label}
              </span>
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                {formatNotificationTitle(n.activityName || n.title, language)}
              </span>
              {n.transactionNumber && (
                <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 font-mono text-[10px] font-bold">
                  {n.transactionNumber}
                </span>
              )}
              {n.currentStatus && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                    n.actionStatus === 'accepted' || n.actionStatus === 'confirmed' || n.currentStatus === 'APPROVED'
                      ? 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300'
                      : n.actionStatus === 'rejected' || n.currentStatus === 'REJECTED' || n.currentStatus === 'DISPUTED'
                      ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300'
                      : 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300'
                  }`}
                >
                  {n.currentStatus}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
              {formatNotificationText(n.message, language)}
            </p>

            {/* Context-Aware Structured Metadata Fields */}
            <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] bg-white/80 dark:bg-slate-900/60 rounded-lg p-2 border border-slate-200/80 dark:border-slate-700/60">
              {metaCells.map((cell, idx) => (
                <div key={`${n.id}-meta-${idx}`} className="min-w-0">
                  <span className="text-slate-400 block text-[10px] truncate">{cell.label}</span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200 truncate block" title={cell.value}>
                    {cell.value || '-'}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[10px] text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1 ltr-keep">
                <Clock className="w-3 h-3" />
                {formatQatarDateTime(n.createdAt)}
              </span>
              {n.actionStatus && n.actionStatus !== 'pending' && (
                <span
                  className={`font-semibold ${
                    n.actionStatus === 'rejected' || n.actionStatus === 'cancelled'
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {n.actionStatus.toUpperCase()} {t('by')} {n.actionBy || t('Staff')}
                  {n.actionReason ? ` (${n.actionReason})` : ''}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Actions Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
          <div className="flex flex-wrap items-center gap-1.5">
            {canAct &&
              n.availableActions?.map((act) => (
                <button
                  key={act}
                  type="button"
                  onClick={() => handleTriggerAction(n, act)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition shadow-xs ${actionButtonClass(act)}`}
                >
                  {actionLabel(act, n)}
                </button>
              ))}
          </div>
          <div className="flex items-center gap-1.5">
            {(isCashVoucherNotification(n) ||
              (n.targetModule && onNavigate && isNavigationAuthorized(n.targetModule))) && (
              <button
                type="button"
                onClick={() => handleOpenRelated(n)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-800 dark:text-white text-[11px] font-semibold transition"
              >
                <ExternalLink className="w-3 h-3" />
                {isCashVoucherNotification(n) ? t('Open Voucher') : t('Open')}
              </button>
            )}
            {!notifRead && (
              <button
                type="button"
                onClick={() => erpStore.markNotificationRead(n.id, currentUser.name, currentUser.id)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-semibold transition"
              >
                <Check className="w-3 h-3" />
                {t('Mark Read')}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  const portalRoot = typeof document !== 'undefined' ? document.body : null;

  return (
    <div className="relative shrink-0">
      <button
        ref={bellButtonRef}
        type="button"
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        onClick={() => {
          setIsOpen((v) => !v);
          setFeedback(null);
        }}
        title={t('Notifications & Pending Handovers')}
        className="relative flex items-center justify-center w-9 h-9 rounded-xl liquid-glass-control border text-slate-700 dark:text-slate-200 liquid-glass-btn-press"
      >
        <Bell className="w-4 h-4" />
        {bellBadgeCount > 0 && (
          <span className={`absolute -top-1 ${isRtl ? '-left-1' : '-right-1'} min-w-[18px] h-[18px] px-1 rounded-full ${pendingCount > 0 ? 'bg-amber-600' : 'bg-rose-600'} text-white text-[10px] font-black flex items-center justify-center shadow ltr-keep`}>
            {bellBadgeCount > 99 ? '99+' : bellBadgeCount}
          </span>
        )}
      </button>

      {/* Dropdown Panel (Rendered via Portal to document.body so header overflow/stacking never clips on PC) */}
      {isOpen && portalRoot && createPortal(
        <div dir={isRtl ? 'rtl' : 'ltr'}>
          <div className="fixed inset-0 z-[120]" onClick={() => setIsOpen(false)} />
          <div
            role="dialog"
            aria-label={t('Notifications')}
            style={{
              top: `${panelPos.top}px`,
              left: `${panelPos.left}px`,
              width: `${panelPos.width}px`,
              maxHeight: `${panelPos.maxHeight}px`,
            }}
            className="fixed z-[125] flex flex-col liquid-glass-dropdown text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/70 rounded-2xl overflow-hidden"
          >
            <div className="shrink-0 px-4 py-3 border-b border-slate-200/75 dark:border-slate-700/60 flex items-center justify-between gap-2 bg-white/40 dark:bg-slate-800/45">
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Bell className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
                  {t('Notifications')}
                  {pendingCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-black ltr-keep">
                      {pendingCount} {t('Pending')}
                    </span>
                  )}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {lockedWorkspaceBranchId
                    ? `${t('Branch')}: ${erpStore.getBranchName(lockedWorkspaceBranchId)}`
                    : t('Real-time alerts, closings, staff, branches & approvals')}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => erpStore.markAllNotificationsReadForUser(currentUser, { branchId: effectiveBranchFilterId })}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold transition"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    {t('Read All')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    setHistoryOpen(true);
                  }}
                  className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300"
                  title={t('Full Notification History')}
                >
                  <History className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Inline Quick Tabs & Branch Selector right inside Dropdown */}
            <div className="shrink-0 px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', `${t('All')} (${notifications.length})`],
                    ['pending', `${t('Pending Approvals')} (${pendingCount})`],
                    ['unread', `${t('Unread')} (${unreadCount})`],
                  ] as const
                ).map(([tabId, label]) => (
                  <button
                    key={tabId}
                    type="button"
                    onClick={() => setDropdownTab(tabId)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                      dropdownTab === tabId
                        ? tabId === 'pending'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'bg-cyan-600 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {isSuper && !lockedWorkspaceBranchId && activeBranchOptions.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 shrink-0">{t('Branch')}:</span>
                  <select
                    value={adminBranchFilter}
                    onChange={(e) => setAdminBranchFilter(e.target.value)}
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-2 py-1 text-[11px] font-semibold focus:outline-none focus:ring-1 focus:ring-cyan-500"
                  >
                    <option value="ALL">{t('All Branches')}</option>
                    {activeBranchOptions.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.shopName || b.name} ({b.branchCode})
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {feedback && (
              <div
                className={`mx-3 mt-2 p-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-700'
                }`}
              >
                {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="p-3 min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-2.5">
              {dropdownList.length === 0 ? (
                <div className="text-center py-8 text-xs text-slate-500 dark:text-slate-400">
                  {dropdownTab === 'pending'
                    ? t('No pending approvals right now.')
                    : t('No notifications right now. Real-time events will appear here automatically.')}
                </div>
              ) : (
                dropdownList.slice(0, 30).map(renderCard)
              )}
            </div>

            <div className="shrink-0 px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('Showing {shown} of {total}', { shown: Math.min(30, dropdownList.length), total: dropdownList.length })}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setHistoryOpen(true);
                }}
                className="text-xs font-bold text-cyan-600 dark:text-cyan-400 hover:underline flex items-center gap-1"
              >
                <History className="w-3.5 h-3.5" />
                {t('View Full History')}
              </button>
            </div>
          </div>
        </div>,
        portalRoot
      )}

      {/* Full Notification History Modal (Portal) */}
      {historyOpen && portalRoot && createPortal(
        <div dir={isRtl ? 'rtl' : 'ltr'} className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/55 liquid-glass-backdrop p-3 sm:p-4">
          <div className="liquid-glass-modal text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/70 rounded-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/75 dark:border-slate-700/60 flex items-center justify-between bg-white/40 dark:bg-slate-800/45">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Bell className="w-5 h-5 text-cyan-600 dark:text-cyan-400" />
                  {t('Complete Notification & Action History')}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {lockedWorkspaceBranchId
                    ? `${t('Branch')}: ${erpStore.getBranchName(lockedWorkspaceBranchId)}`
                    : t('All real-time alerts, collections, warranty updates & approvals')}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {isSuper && !lockedWorkspaceBranchId && activeBranchOptions.length > 1 && (
                  <select
                    value={adminBranchFilter}
                    onChange={(e) => setAdminBranchFilter(e.target.value)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 px-2.5 py-1.5 text-xs font-semibold"
                  >
                    <option value="ALL">{t('All Branches')}</option>
                    {activeBranchOptions.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.shopName || b.name} ({b.branchCode})
                      </option>
                    ))}
                  </select>
                )}
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => erpStore.markAllNotificationsReadForUser(currentUser, { branchId: effectiveBranchFilterId })}
                    className="px-3 py-1.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <CheckCheck className="w-4 h-4" />
                    {t('Mark All Read')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  className="p-2 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="px-5 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 bg-white dark:bg-slate-900">
              {(
                [
                  ['all', `${t('All')} (${notifications.length})`],
                  ['unread', `${t('Unread')} (${unreadCount})`],
                  [
                    'pending',
                    `${t('Pending Approvals')} (${pendingCount})`,
                  ],
                  ['acted', `${t('Action History')} (${notifications.filter((n) => n.actionStatus && n.actionStatus !== 'pending').length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilterTab(key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${
                    filterTab === key
                      ? 'bg-cyan-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {feedback && (
              <div
                className={`mx-5 mt-3 p-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border border-rose-300'
                }`}
              >
                {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="p-5 min-h-0 overflow-y-auto overscroll-contain space-y-3 flex-1">
              {filteredList.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-500 dark:text-slate-400">{t('No matching notifications in this view.')}</div>
              ) : (
                filteredList.map(renderCard)
              )}
            </div>
          </div>
        </div>,
        portalRoot
      )}

      {/* Interactive OK / Cancel Confirmation Dialog (Portal) */}
      {confirmState && portalRoot && createPortal(
        <div dir={isRtl ? 'rtl' : 'ltr'} className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/65 liquid-glass-backdrop p-4">
          <div className="liquid-glass-modal text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/70 rounded-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  confirmState.action === 'reject' || confirmState.action === 'cancel'
                    ? 'bg-rose-100 dark:bg-rose-500/20 text-rose-600 dark:text-rose-400'
                    : 'bg-cyan-100 dark:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400'
                }`}
              >
                {confirmState.action === 'receive_payment' || confirmState.action === 'collect' ? (
                  <DollarSign className="w-5 h-5" />
                ) : confirmState.action === 'reject' ? (
                  <AlertTriangle className="w-5 h-5" />
                ) : (
                  <PackageCheck className="w-5 h-5" />
                )}
              </div>
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  {t('Confirm')} "{actionLabel(confirmState.action, confirmState.notif)}"
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {confirmState.notif.activityName || confirmState.notif.title}
                  {confirmState.notif.transactionNumber ? ` (${confirmState.notif.transactionNumber})` : ''}
                </p>
                {typeof confirmState.notif.amount === 'number' && confirmState.notif.amount > 0 && (
                  <p className="text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-1 ltr-keep">
                    {t('Amount')}: QAR {confirmState.notif.amount.toFixed(2)}
                  </p>
                )}
              </div>
            </div>

            {confirmState.action === 'reject' ? (
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {t('Reason for Rejection / Discrepancy *')}
                </label>
                <textarea
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  rows={3}
                  placeholder={t('Enter mandatory reason...')}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-rose-500"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  {t('Optional Note')}
                </label>
                <input
                  type="text"
                  value={reasonInput}
                  onChange={(e) => setReasonInput(e.target.value)}
                  placeholder={t('Optional remark for audit trail...')}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmState(null)}
                className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleExecuteConfirmedAction}
                className={`px-4 py-2 rounded-xl text-xs font-bold shadow transition ${actionButtonClass(confirmState.action)}`}
              >
                {busy ? t('Processing...') : t('OK — Confirm Action')}
              </button>
            </div>
          </div>
        </div>,
        portalRoot
      )}
      {previewVoucher && portalRoot && createPortal(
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
    </div>
  );
};
