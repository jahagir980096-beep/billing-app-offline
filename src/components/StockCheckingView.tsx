import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ClipboardCheck,
  Camera,
  Barcode,
  Search,
  Plus,
  Minus,
  Save,
  CheckCircle2,
  FileText,
  FileSpreadsheet,
  Download,
  Printer,
  History,
  ShieldCheck,
  AlertTriangle,
  ArrowLeft,
  PlayCircle,
  X,
  Send,
  XCircle,
  Clock,
  Edit3,
  Trash2,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import {
  EmployeeUser,
  StockCheckItem,
  StockCheckSession,
  StockShortageBill,
  StockShortageBillStatus,
} from '../types/erp';
import { canViewCostPolicy, isAdminRole, isReadOnlySupervisor } from '../services/security';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { NumericInput } from './NumericInput';
import { formatQatarDateTime, getQatarNowIso, getQatarTodayYmd } from '../utils/qatarDate';
import { saveDraftRecord } from '../services/offlineDb';
import { triggerSavedToast } from '../services/notifySave';
import { useLanguage } from '../i18n/LanguageContext';
import { QuickUnifiedBarcodeModal, UnifiedStickerItem, buildUnifiedStickerItem } from './UnifiedBarcodeSticker';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { InvoiceModal } from './InvoiceModal';
import { DocumentActionBar } from './DocumentActionBar';
import { UnifiedPrintHeader } from './UnifiedPrintHeader';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import { ProductStockDetailsModal } from './ProductStockDetailsModal';
import {
  StockCheckMode,
  exportStockCheckingExcel,
  exportStockCheckingPdf,
  printStockCheckingDenseSheet,
} from '../utils/stockCheckingExport';
import { formatProductDisplayName } from '../utils/productSpecFormat';
import { useCostVisibility, MASKED_COST_TEXT } from '../contexts/CostVisibilityContext';

interface StockCheckingViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
}

type CheckFilter =
  | 'All Products'
  | 'Stock Available'
  | 'Stock OK'
  | 'Short Stock'
  | 'Excess Stock'
  | 'No Stock'
  | 'Not Checked'
  | 'Barcode Scanned';

export const StockCheckingView: React.FC<StockCheckingViewProps> = ({ currentUser, onBack }) => {
  const { t, dir, isRtl, translateRole } = useLanguage();
  const [, setTick] = useState(0);
  const [printStockCheckDoc, setPrintStockCheckDoc] = useState<any | null>(null);
  useEffect(() => {
    const unsub = erpStore.subscribe(() => setTick((t) => t + 1));
    return () => unsub();
  }, []);

  const isAdmin = isAdminRole(currentUser.role);
  const isSupervisor = isReadOnlySupervisor(currentUser.role);
  const isReadOnly = isSupervisor;
  const perms = erpStore.getStockCheckPermissionsForUser(currentUser);
  const canEditSession = !isSupervisor && (perms.edit || perms.saveDraft || perms.save);

  const { isCostRevealed } = useCostVisibility();
  const canSeeCost = isCostRevealed;

  const defaultBranch = isAdmin
    ? erpStore.activeBranchId !== 'ALL'
      ? erpStore.activeBranchId
      : erpStore.getDefaultBranchId()
    : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser.branchId);

  const buildItemsForMode = (branchId: string, mode: StockCheckMode): StockCheckItem[] => {
    const base = erpStore.buildStockCheckItemsForBranch(branchId);
    if (mode === 'system') {
      return base.map((it) =>
        erpStore.recalculateStockCheckItem({
          ...it,
          physicalCount: it.systemStock,
        })
      );
    }
    // Manual Check Mode: strictly blank physicalCount (null) so cells stay empty for manual entry/printing
    return base.map((it) =>
      erpStore.recalculateStockCheckItem({
        ...it,
        physicalCount: null,
      })
    );
  };

  const [selectedBranchId, setSelectedBranchId] = useState(defaultBranch);
  const [activeTab, setActiveTab] = useState<'count' | 'shortage_bills' | 'excess_report' | 'history'>('count');
  const [checkMode, setCheckMode] = useState<StockCheckMode>('system');
  const [rowsPerColumn, setRowsPerColumn] = useState<number>(40);
  const countInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | undefined>(undefined);
  const [items, setItems] = useState<StockCheckItem[]>(() => buildItemsForMode(defaultBranch, 'system'));
  const [notes, setNotes] = useState('');
  const [filterMode, setFilterMode] = useState<CheckFilter>('All Products');
  const [searchQuery, setSearchQuery] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [statusBanner, setStatusBanner] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const [activeBillModal, setActiveBillModal] = useState<StockShortageBill | null>(null);
  const [historyModalSession, setHistoryModalSession] = useState<StockCheckSession | null>(null);
  const [rejectModalSession, setRejectModalSession] = useState<StockCheckSession | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [cancelModalSession, setCancelModalSession] = useState<StockCheckSession | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [billSearch, setBillSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const autoSaveTimerRef = useRef<number | null>(null);
  const excessTableRef = useRef<HTMLDivElement>(null);
  const shortageBillRef = useRef<HTMLDivElement>(null);
  const [barcodeStickerTarget, setBarcodeStickerTarget] = useState<UnifiedStickerItem | null>(null);
  const [detailsModalTarget, setDetailsModalTarget] = useState<{
    itemId: string;
    module: 'mobile' | 'watch' | 'accessory';
    initialTab?: 'overview' | 'purchases' | 'edit';
    readOnly?: boolean;
  } | null>(null);
  const canViewPricePoints = erpStore.canViewPricePoints(currentUser);

  const openUnifiedStickerForRow = (it: StockCheckItem) => {
    const mob = it.module === 'mobile' ? erpStore.mobilePhones.find((m) => m.id === it.itemId) : undefined;
    const watch = it.module === 'watch' ? erpStore.watches.find((w) => w.id === it.itemId) : undefined;
    const acc = it.module !== 'mobile' && it.module !== 'watch' ? erpStore.accessories.find((a) => a.id === it.itemId) : undefined;
    const matched = mob || watch || acc;
    setBarcodeStickerTarget(
      buildUnifiedStickerItem({
        id: it.itemId,
        branchId: matched?.branchId || selectedBranchId,
        nameEn: matched?.nameEn || it.productName,
        localName: matched?.localName || matched?.nameSecondary || it.localName,
        ram: mob?.ram || watch?.ram || acc?.ram || it.ram,
        storage: mob?.storage || watch?.storage || acc?.storage || it.storage || mob?.storageRam,
        storageRam: mob?.storageRam,
        priceCode: matched?.priceCode || matched?.costCode,
        purchasePrice: matched?.purchasePrice ?? it.costPrice,
        sellingPrice: matched?.sellingPrice,
        barcodePrintPrice: matched?.barcodePrintPrice ?? matched?.mrp,
        barcode: it.barcode,
        itemCode: it.itemCode,
      })
    );
  };

  const activeSession = currentSessionId
    ? erpStore.stockCheckSessions.find((s) => s.id === currentSessionId && !s.isDeleted)
    : undefined;

  const [deleteConfirmSession, setDeleteConfirmSession] = useState<StockCheckSession | null>(null);
  const [deletingSession, setDeletingSession] = useState(false);

  const isSessionLocked =
    Boolean(activeSession?.adjustmentApproved) ||
    activeSession?.status === 'approved' ||
    activeSession?.status === 'cancelled';

  const latestBranchDraft = useMemo(
    () =>
      erpStore.stockCheckSessions.find(
        (s) =>
          !s.isDeleted &&
          erpStore.isSameBranch(s.branchId, selectedBranchId) &&
          s.status === 'draft' &&
          s.id !== currentSessionId
      ),
    [erpStore.storeVersion, erpStore.stockCheckSessions, selectedBranchId, currentSessionId]
  );

  // Live-sync Stock Checking rows with unified erpStore updates (Purchase Multi/Merge,
  // Stock Master / Barcode Manager edits, or live sales) while preserving any entered physical counts & scans
  useEffect(() => {
    const unsub = erpStore.subscribe(() => {
      if (isSessionLocked) return;
      const freshBranchItems = erpStore.buildStockCheckItemsForBranch(selectedBranchId);
      const freshByKey = new Map<string, StockCheckItem>();
      const freshByBarcode = new Map<string, StockCheckItem>();
      const freshByCode = new Map<string, StockCheckItem>();
      const freshByName = new Map<string, StockCheckItem>();
      for (const f of freshBranchItems) {
        freshByKey.set(`${f.module}:${f.itemId}`, f);
        const bcKey = (f.barcode || '').trim().toLowerCase();
        if (bcKey && !freshByBarcode.has(`${f.module}:bc:${bcKey}`)) {
          freshByBarcode.set(`${f.module}:bc:${bcKey}`, f);
        }
        const pcKey = (f.itemCode || '').trim().toLowerCase();
        if (pcKey && !freshByCode.has(`${f.module}:pc:${pcKey}`)) {
          freshByCode.set(`${f.module}:pc:${pcKey}`, f);
        }
        const nmKey = (f.productName || '').trim().toLowerCase();
        if (nmKey && !freshByName.has(`${f.module}:nm:${nmKey}`)) {
          freshByName.set(`${f.module}:nm:${nmKey}`, f);
        }
      }
      setItems((prev) => {
        const seen = new Set<string>();
        let changed = false;
        const next: StockCheckItem[] = [];
        const pickUnseen = (candidate?: StockCheckItem): StockCheckItem | undefined => {
          if (!candidate) return undefined;
          return seen.has(`${candidate.module}:${candidate.itemId}`) ? undefined : candidate;
        };
        for (const existing of prev) {
          const directKey = `${existing.module}:${existing.itemId}`;
          const bcKey = (existing.barcode || '').trim().toLowerCase();
          const pcKey = (existing.itemCode || '').trim().toLowerCase();
          const nmKey = (existing.productName || '').trim().toLowerCase();
          const fresh =
            pickUnseen(freshByKey.get(directKey)) ||
            (bcKey ? pickUnseen(freshByBarcode.get(`${existing.module}:bc:${bcKey}`)) : undefined) ||
            (pcKey ? pickUnseen(freshByCode.get(`${existing.module}:pc:${pcKey}`)) : undefined) ||
            (nmKey ? pickUnseen(freshByName.get(`${existing.module}:nm:${nmKey}`)) : undefined);
          if (!fresh) {
            // Keep counted or manually entered rows even if stock dropped to 0/soft-deleted; drop stale uncounted row
            const hasManualCount =
              existing.physicalCount !== null &&
              (existing.scanCount > 0 || checkMode !== 'system' || existing.physicalCount !== existing.systemStock);
            if (hasManualCount) {
              next.push(existing);
              seen.add(directKey);
            } else {
              changed = true;
            }
            continue;
          }
          const matchedKey = `${fresh.module}:${fresh.itemId}`;
          seen.add(matchedKey);
          const sameData =
            existing.itemId === fresh.itemId &&
            existing.systemStock === fresh.systemStock &&
            existing.costPrice === fresh.costPrice &&
            existing.priceCode === fresh.priceCode &&
            existing.barcode === fresh.barcode &&
            existing.itemCode === fresh.itemCode &&
            existing.productName === fresh.productName &&
            existing.localName === fresh.localName &&
            existing.ram === fresh.ram &&
            existing.storage === fresh.storage;
          if (!sameData) {
            changed = true;
            const keepPhysical =
              checkMode === 'system' && existing.scanCount === 0 && existing.physicalCount === existing.systemStock
                ? fresh.systemStock
                : existing.physicalCount;
            next.push(
              erpStore.recalculateStockCheckItem({
                ...existing,
                itemId: fresh.itemId,
                productName: fresh.productName,
                localName: fresh.localName,
                itemCode: fresh.itemCode,
                barcode: fresh.barcode,
                category: fresh.category,
                ram: fresh.ram,
                storage: fresh.storage,
                color: fresh.color,
                systemStock: fresh.systemStock,
                costPrice: fresh.costPrice,
                priceCode: fresh.priceCode,
                physicalCount: keepPhysical,
              })
            );
          } else {
            next.push(existing);
          }
        }
        // Append any newly created/purchased products in this branch
        for (const fresh of freshBranchItems) {
          const key = `${fresh.module}:${fresh.itemId}`;
          if (!seen.has(key)) {
            changed = true;
            next.push(
              erpStore.recalculateStockCheckItem({
                ...fresh,
                physicalCount: checkMode === 'system' ? fresh.systemStock : null,
              })
            );
          }
        }
        return changed ? next.sort((a, b) => a.productName.localeCompare(b.productName)) : prev;
      });
    });
    return unsub;
  }, [selectedBranchId, isSessionLocked, checkMode]);

  // Consume deep-link from notifications (Session or Shortage Bill)
  useEffect(() => {
    const link = erpStore.consumePendingDeepLink('stock_checking');
    if (!link?.recordId) return;
    const matchedSession = erpStore.stockCheckSessions.find((s) => s.id === link.recordId);
    if (matchedSession) {
      setSelectedBranchId(matchedSession.branchId);
      setCurrentSessionId(matchedSession.id);
      setItems(matchedSession.items);
      setNotes(matchedSession.notes || '');
      setActiveTab('count');
      setStatusBanner({
        type: 'info',
        text: `Opened Stock Check ${matchedSession.sessionNumber} (${matchedSession.status.toUpperCase()}) from notification.`,
      });
      return;
    }
    const matchedBill = erpStore.stockShortageBills.find((b) => b.id === link.recordId);
    if (matchedBill) {
      setActiveTab('shortage_bills');
      setActiveBillModal(matchedBill);
    }
  }, []);

  // Auto-save draft helper so work is never lost on scan, edit, or Back
  const persistAutoDraft = async (nextItems: StockCheckItem[], showDraftToast = false): Promise<StockCheckSession | null> => {
    if (!canEditSession || isSessionLocked) return null;
    const hasCounted = nextItems.some((i) => i.physicalCount !== null);
    if (!hasCounted && !currentSessionId) return null;

    const nowIso = getQatarNowIso();
    // Instant IndexedDB draft backup
    saveDraftRecord({
      draftKey: `stock_check:${currentSessionId || `pending_${selectedBranchId}`}`,
      module: 'stock_check',
      branchId: selectedBranchId,
      userId: currentUser.id,
      updatedAt: nowIso,
      data: {
        id: currentSessionId,
        branchId: selectedBranchId,
        items: nextItems,
        notes,
        updatedAt: nowIso,
      },
    }).catch(() => {});

    try {
      const saved = await erpStore.saveStockCheckSession(
        {
          id: currentSessionId,
          branchId: selectedBranchId,
          items: nextItems,
          notes,
          complete: false,
          silentDraft: true,
        },
        currentUser
      );
      setCurrentSessionId(saved.id);
      if (showDraftToast) {
        triggerSavedToast('Your Stock Checking has been automatically saved as Draft. You can continue later.');
      }
      return saved;
    } catch {
      return null;
    }
  };

  const scheduleAutoDraftSave = (nextItems: StockCheckItem[]) => {
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      persistAutoDraft(nextItems, false);
    }, 650);
  };

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, []);

  const handleBackWithAutoDraft = async () => {
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const hasCounted = items.some((i) => i.physicalCount !== null);
    if (hasCounted && canEditSession && !isSessionLocked) {
      await persistAutoDraft(items, true);
    }
    onBack?.();
  };

  // Switch branch safely (Admin / Super Admin only; non-admins are strictly locked to their branch)
  const canSwitchBranch = isAdmin;
  const handleBranchSwitch = (branchId: string) => {
    if (!canSwitchBranch) return;
    setSelectedBranchId(branchId);
    setCurrentSessionId(undefined);
    setItems(buildItemsForMode(branchId, checkMode));
    setNotes('');
    setStatusBanner(null);
  };

  // Switch between System Check (auto-populate system stock) and Manual Check (blank count boxes)
  const handleCheckModeSwitch = (nextMode: StockCheckMode) => {
    setCheckMode(nextMode);
    if (isSessionLocked) {
      setStatusBanner({
        type: 'info',
        text:
          nextMode === 'manual'
            ? t('Export/Print switched to Manual Check Mode (blank count boxes).')
            : t('Export/Print switched to System Check Mode (populated stock quantities).'),
      });
      return;
    }
    if (nextMode === 'system') {
      const populated = items.map((it) =>
        erpStore.recalculateStockCheckItem({
          ...it,
          physicalCount: it.physicalCount !== null ? it.physicalCount : it.systemStock,
        })
      );
      setItems(populated);
      setStatusBanner({
        type: 'info',
        text: t('System Check Mode active: system stock quantities auto-populated. Edit or scan counts directly.'),
      });
    } else {
      const cleared = items.map((it) =>
        erpStore.recalculateStockCheckItem({
          ...it,
          physicalCount: null,
          scanCount: 0,
        })
      );
      setItems(cleared);
      setStatusBanner({
        type: 'info',
        text: t('Manual Check Mode active: stock count column left completely blank for manual counting & PDF/Excel printing.'),
      });
    }
  };

  // USB / Bluetooth HID scanner keyboard capture when not focused in other inputs
  useEffect(() => {
    if (activeTab !== 'count' || scannerOpen || !canEditSession || isSessionLocked) return;
    let buf = '';
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      const elId = document.activeElement?.id;
      if ((tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') && elId !== 'stockCheckScanInput') {
        return;
      }
      const now = Date.now();
      if (last && now - last > 85) buf = '';
      last = now;
      if (e.key === 'Enter' || e.key === 'Tab') {
        if (buf.length >= 3) {
          e.preventDefault();
          const code = buf.trim();
          buf = '';
          handleScanCode(code);
        } else {
          buf = '';
        }
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        buf += e.key;
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [activeTab, scannerOpen, items, canEditSession, isSessionLocked]);

  const handleScanCode = (rawCode: string) => {
    if (!canEditSession || isSessionLocked) return;
    const clean = rawCode.trim().toLowerCase();
    if (!clean) return;
    setStatusBanner(null);

    let matchedIdx = items.findIndex(
      (it) =>
        it.barcode.toLowerCase() === clean ||
        (it.itemCode && it.itemCode.toLowerCase() === clean) ||
        it.itemId.toLowerCase() === clean
    );

    const resolvedScan = erpStore.resolveBarcodeScan(rawCode, selectedBranchId, 'all', { includeZeroStock: true });

    if (matchedIdx === -1 && resolvedScan) {
      matchedIdx = items.findIndex(
        (it) =>
          it.itemId === resolvedScan.product.id ||
          it.barcode.toLowerCase() === resolvedScan.product.barcode.toLowerCase() ||
          (resolvedScan.product.productCode && it.itemCode?.toLowerCase() === resolvedScan.product.productCode.toLowerCase())
      );
    }

    if (matchedIdx === -1) {
      const mob = erpStore.mobilePhones.find(
        (m) =>
          !m.isDeleted &&
          erpStore.isSameBranch(m.branchId, selectedBranchId) &&
          (m.imei1.toLowerCase() === clean || (m.barcode && m.barcode.toLowerCase() === clean))
      );
      if (mob) {
        matchedIdx = items.findIndex(
          (it) =>
            it.module === 'mobile' &&
            ((mob.barcode && it.barcode.toLowerCase() === mob.barcode.toLowerCase()) || it.itemId === mob.id)
        );
      }
    }

    if (matchedIdx === -1) {
      setStatusBanner({
        type: 'err',
        text: `Not Found: No product in ${erpStore.getBranchName(selectedBranchId)} matched "${rawCode}".`,
      });
      setScanInput('');
      return;
    }

    const matched = items[matchedIdx];
    const nextQty = matched.physicalCount === null ? 1 : matched.physicalCount + 1;
    const nextItems = items.map((it, i) =>
      i !== matchedIdx
        ? it
        : erpStore.recalculateStockCheckItem({
            ...it,
            physicalCount: nextQty,
            scanCount: (it.scanCount || 0) + 1,
            lastScannedAt: getQatarNowIso(),
          })
    );
    setItems(nextItems);
    scheduleAutoDraftSave(nextItems);

    const batchInfo = resolvedScan?.matchedBatch
      ? ` · ${resolvedScan.matchedBatch.batchNumber}${resolvedScan.matchedBatch.warrantyPeriod ? ` (${resolvedScan.matchedBatch.warrantyPeriod})` : ''}`
      : resolvedScan?.product.warrantyPeriod
      ? ` · ${resolvedScan.product.warrantyPeriod}`
      : '';
    setStatusBanner({
      type: 'ok',
      text: `Scanned: ${matched.productName}${batchInfo} → Physical Count: ${nextQty} (Auto-Drafted)`,
    });
    setScanInput('');
  };

  const updateRowCount = (idx: number, nextCount: number | null) => {
    if (!canEditSession || isSessionLocked) return;
    const nextItems = items.map((it, i) =>
      i === idx
        ? erpStore.recalculateStockCheckItem({
            ...it,
            physicalCount: nextCount,
            lastScannedAt: getQatarNowIso(),
          })
        : it
    );
    setItems(nextItems);
    scheduleAutoDraftSave(nextItems);
  };

  const summary = useMemo(() => {
    const totalProducts = items.length;
    const totalSystemStock = items.reduce((s, i) => s + i.systemStock, 0);
    const totalPhysicalStock = items.reduce((s, i) => s + (i.physicalCount ?? 0), 0);
    const totalShortQty = items.reduce((s, i) => s + i.shortQty, 0);
    const totalExcessQty = items.reduce((s, i) => s + i.excessQty, 0);
    const stockOkCount = items.filter((i) => i.status === 'Stock OK').length;
    const notCheckedCount = items.filter((i) => i.status === 'Not Checked').length;
    return {
      totalProducts,
      totalSystemStock,
      totalPhysicalStock,
      totalShortQty,
      totalExcessQty,
      stockOkCount,
      notCheckedCount,
    };
  }, [items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items
      .map((it, idx) => ({ it, idx }))
      .filter(({ it }) => {
        if (filterMode === 'Stock Available' && it.systemStock <= 0) return false;
        if (filterMode === 'Stock OK' && it.status !== 'Stock OK') return false;
        if (filterMode === 'Short Stock' && it.status !== 'Short Stock') return false;
        if (filterMode === 'Excess Stock' && it.status !== 'Excess Stock') return false;
        if (filterMode === 'No Stock' && it.status !== 'No Stock') return false;
        if (filterMode === 'Not Checked' && it.status !== 'Not Checked') return false;
        if (filterMode === 'Barcode Scanned' && (it.scanCount || 0) <= 0) return false;

        if (!q) return true;
        return (
          it.productName.toLowerCase().includes(q) ||
          (it.localName || '').toLowerCase().includes(q) ||
          it.barcode.toLowerCase().includes(q) ||
          (it.itemCode || '').toLowerCase().includes(q) ||
          it.category.toLowerCase().includes(q)
        );
      });
  }, [items, filterMode, searchQuery]);

  const focusCountInput = (targetDisplayIdx: number) => {
    if (targetDisplayIdx < 0 || targetDisplayIdx >= filteredItems.length) return;
    const el = countInputRefs.current[targetDisplayIdx];
    if (el && !el.disabled) {
      el.focus();
      el.select();
      el.scrollIntoView({ block: 'nearest' });
    }
  };

  const buildExportPayload = () => ({
    items: filteredItems.map(({ it }) => it),
    mode: checkMode,
    branchName: erpStore.getBranchName(selectedBranchId),
    shopName: erpStore.settings.shopNameEn || 'MY SHOP ERP',
    sessionNumber: activeSession?.sessionNumber || `CHK-${getQatarTodayYmd().replace(/-/g, '')}`,
    checkedBy: currentUser.name,
    dateStr: getQatarTodayYmd(),
    rowsPerColumn,
    columnsPerPage: 2,
  });

  const handlePrintDenseStockSheet = () => {
    const payload = buildExportPayload();
    if (payload.items.length === 0) {
      setStatusBanner({ type: 'err', text: t('No products available to print.') });
      return;
    }
    printStockCheckingDenseSheet(payload);
  };

  const stockCheckHotkeysRef = useRef<(e: KeyboardEvent) => void>(() => {});
  stockCheckHotkeysRef.current = (e: KeyboardEvent) => {
    if (
      barcodeStickerTarget ||
      printStockCheckDoc ||
      activeBillModal ||
      historyModalSession ||
      rejectModalSession ||
      cancelModalSession ||
      detailsModalTarget
    ) {
      return;
    }
    if (e.key === 'F7') {
      const targetRow = filteredItems[0]?.it;
      if (targetRow) {
        e.preventDefault();
        e.stopPropagation();
        openUnifiedStickerForRow(targetRow);
      }
    } else if (e.key === 'F8') {
      e.preventDefault();
      e.stopPropagation();
      handlePrintDenseStockSheet();
    }
  };
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => stockCheckHotkeysRef.current(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleExportStockPdf = () => {
    const payload = buildExportPayload();
    if (payload.items.length === 0) {
      setStatusBanner({ type: 'err', text: t('No products available to export to PDF.') });
      return;
    }
    const file = exportStockCheckingPdf(payload);
    setStatusBanner({
      type: 'ok',
      text: `${t('Exported dense Stock Checking PDF')}: ${file} (${checkMode === 'manual' ? t('Manual Blank Sheet') : t('System Check')}, ${rowsPerColumn} ${t('rows/col')})`,
    });
  };

  const handleExportStockExcel = () => {
    const payload = buildExportPayload();
    if (payload.items.length === 0) {
      setStatusBanner({ type: 'err', text: t('No products available to export to Excel.') });
      return;
    }
    const file = exportStockCheckingExcel(payload);
    setStatusBanner({
      type: 'ok',
      text: `${t('Exported dense Stock Checking Excel')}: ${file} (${checkMode === 'manual' ? t('Manual Blank Sheet') : t('System Check')}, ${rowsPerColumn} ${t('rows/col')})`,
    });
  };

  const handleStartNew = () => {
    setCurrentSessionId(undefined);
    setItems(buildItemsForMode(selectedBranchId, checkMode));
    setNotes('');
    setFilterMode('All Products');
    setStatusBanner({
      type: 'ok',
      text:
        checkMode === 'manual'
          ? `Started new Manual Check (blank count) sheet for ${erpStore.getBranchName(selectedBranchId)}.`
          : `Started new System Check (auto-populated) sheet for ${erpStore.getBranchName(selectedBranchId)}.`,
    });
  };

  const handleSaveSession = async (mode: 'draft' | 'complete' | 'submit') => {
    if (isSupervisor) return;
    setBusy(true);
    setStatusBanner(null);
    try {
      const saved = await erpStore.saveStockCheckSession(
        {
          id: currentSessionId,
          branchId: selectedBranchId,
          items,
          notes,
          complete: mode === 'complete',
          submitForApproval: mode === 'submit',
        },
        currentUser
      );
      setCurrentSessionId(saved.id);
      setItems(saved.items);
      setStatusBanner({
        type: 'ok',
        text:
          mode === 'submit'
            ? `Session ${saved.sessionNumber} submitted for Admin approval.`
            : mode === 'complete'
            ? `Session ${saved.sessionNumber} saved as Completed! Live stock remains untouched until approved.`
            : `Your Stock Checking ${saved.sessionNumber} is saved as Draft. You can continue later.`,
      });
    } catch (err: any) {
      setStatusBanner({ type: 'err', text: err?.message || 'Failed to save session.' });
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateShortageBill = async () => {
    setBusy(true);
    setStatusBanner(null);
    try {
      let sid = currentSessionId;
      if (!sid) {
        const saved = await erpStore.saveStockCheckSession(
          { branchId: selectedBranchId, items, notes, complete: true },
          currentUser
        );
        sid = saved.id;
        setCurrentSessionId(saved.id);
      } else {
        await erpStore.saveStockCheckSession(
          { id: sid, branchId: selectedBranchId, items, notes, complete: true },
          currentUser
        );
      }
      const bill = await erpStore.generateStockShortageBill(sid, notes, currentUser);
      setActiveBillModal(bill);
      setStatusBanner({
        type: 'ok',
        text: `Generated Shortage Bill ${bill.billNumber} (${bill.totalShortQty} units, QAR ${bill.totalShortValue.toFixed(2)}).`,
      });
    } catch (err: any) {
      setStatusBanner({ type: 'err', text: err?.message || 'Failed to generate shortage bill.' });
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAdjustment = async (sessionId: string) => {
    if (!perms.approve && !isAdmin) return;
    setBusy(true);
    setStatusBanner(null);
    try {
      const updated = await erpStore.approveStockCheckAdjustment(sessionId, currentUser);
      setStatusBanner({
        type: 'ok',
        text: `Stock Check ${updated.sessionNumber} Approved & Stock Adjustments applied to branch inventory.`,
      });
    } catch (err: any) {
      setStatusBanner({ type: 'err', text: err?.message || 'Failed to apply adjustments.' });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectModalSession) return;
    setBusy(true);
    try {
      const updated = await erpStore.rejectStockCheckSession(rejectModalSession.id, rejectReason, currentUser);
      setRejectModalSession(null);
      setRejectReason('');
      setStatusBanner({ type: 'err', text: `Rejected ${updated.sessionNumber}: ${updated.rejectionReason}` });
    } catch (err: any) {
      setStatusBanner({ type: 'err', text: err?.message || 'Failed to reject session.' });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelModalSession) return;
    setBusy(true);
    try {
      const updated = await erpStore.cancelStockCheckSession(cancelModalSession.id, cancelReason, currentUser);
      setCancelModalSession(null);
      setCancelReason('');
      if (currentSessionId === updated.id) {
        setCurrentSessionId(undefined);
        setItems(buildItemsForMode(selectedBranchId, checkMode));
      }
      setStatusBanner({ type: 'info', text: `Cancelled Stock Check ${updated.sessionNumber}.` });
    } catch (err: any) {
      setStatusBanner({ type: 'err', text: err?.message || 'Failed to cancel session.' });
    } finally {
      setBusy(false);
    }
  };

  const handleResumeSession = (sess: StockCheckSession) => {
    setSelectedBranchId(sess.branchId);
    setCurrentSessionId(sess.id);
    setItems(sess.items);
    setNotes(sess.notes || '');
    setActiveTab('count');
    setStatusBanner({ type: 'ok', text: `Loaded session ${sess.sessionNumber} (${sess.status.toUpperCase()}).` });
  };

  // Zero file downloads: Stock shortage bills and excess reports open directly to print

  const branchSessions = useMemo(
    () =>
      erpStore.stockCheckSessions.filter(
        (s) =>
          !s.isDeleted &&
          (isAdmin && !erpStore.openedBranchId
            ? true
            : erpStore.isSameBranch(s.branchId, erpStore.openedBranchId || selectedBranchId))
      ),
    [erpStore.storeVersion, erpStore.stockCheckSessions, erpStore.openedBranchId, isAdmin, selectedBranchId]
  );

  const handleConfirmDeleteSession = async () => {
    if (!deleteConfirmSession || deletingSession) return;
    setDeletingSession(true);
    try {
      const target = deleteConfirmSession;
      await erpStore.deleteStockCheckSession(target.id, currentUser);
      if (currentSessionId === target.id) {
        setCurrentSessionId(undefined);
        setItems(buildItemsForMode(selectedBranchId, checkMode));
        setNotes('');
      }
      setDeleteConfirmSession(null);
      setStatusBanner({
        type: 'ok',
        text: `${t('Deleted Stock Checking session')}: ${target.sessionNumber}`,
      });
    } catch (err: any) {
      setStatusBanner({
        type: 'err',
        text: err?.message || t('Failed to delete Stock Checking session.'),
      });
    } finally {
      setDeletingSession(false);
    }
  };

  const visibleBills = useMemo(() => {
    const q = billSearch.trim().toLowerCase();
    return erpStore.stockShortageBills
      .filter((b) =>
        isAdmin && !erpStore.openedBranchId
          ? true
          : erpStore.isSameBranch(b.branchId, erpStore.openedBranchId || selectedBranchId)
      )
      .filter(
        (b) =>
          !q ||
          b.billNumber.toLowerCase().includes(q) ||
          b.branchName.toLowerCase().includes(q) ||
          b.createdAt.toLowerCase().includes(q) ||
          b.items.some((i) => i.productName.toLowerCase().includes(q) || i.barcode.toLowerCase().includes(q))
      );
  }, [erpStore.storeVersion, erpStore.stockShortageBills, isAdmin, currentUser, selectedBranchId, billSearch]);

  const excessItems = useMemo(() => items.filter((i) => i.excessQty > 0), [items]);

  const statusPillColor = (status: StockCheckItem['status']) => {
    switch (status) {
      case 'Stock OK':
        return 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300';
      case 'Short Stock':
        return 'bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300';
      case 'Excess Stock':
        return 'bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300';
      case 'No Stock':
        return 'bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300';
      default:
        return 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300';
    }
  };

  return (
    <div dir={dir} className="space-y-2.5">
      {/* Compact Header */}
      <div className="p-2.5 sm:p-3 bg-white dark:bg-slate-800/70 rounded-lg border border-slate-300 dark:border-slate-700 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={handleBackWithAutoDraft}
                className="flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-medium border border-slate-300 dark:border-slate-700"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
              </button>
            )}
            <span className="w-6 h-6 rounded bg-cyan-100 dark:bg-cyan-500/20 text-cyan-600 dark:text-cyan-400 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
              {t('Stock Checking / Physical Stock Verification')}
            </h2>
            {activeSession && (
              <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 font-mono text-[10.5px] font-semibold">
                {activeSession.sessionNumber} ({t(activeSession.status.replace('_', ' '))})
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {canSwitchBranch ? (
            <select
              value={selectedBranchId}
              onChange={(e) => handleBranchSwitch(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-base md:text-xs font-bold text-slate-900 dark:text-white"
            >
              {(isAdmin
                ? erpStore.branches.filter((b) => !b.isDeleted)
                : erpStore.getAuthorizedBranches(currentUser)
              ).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.branchCode})
                </option>
              ))}
            </select>
          ) : (
            <span className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200">
              {t('Branch')}: {erpStore.getBranchName(selectedBranchId)}
            </span>
          )}

          {/* Print, PDF & Excel Export Controls — Strictly inside Stock Checking only */}
          <button
            type="button"
            onClick={handlePrintDenseStockSheet}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            title={t('Print compact column-by-column Excel-style Stock Checking sheet (40-45 rows/page)')}
          >
            <Printer className="w-3.5 h-3.5" /> {t('Print Sheet')}
          </button>
          <button
            type="button"
            onClick={handleExportStockPdf}
            className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            title={t('Export compact column-by-column Stock Checking sheet to PDF (.pdf)')}
          >
            <Download className="w-3.5 h-3.5" /> {t('Export PDF')}
          </button>
          <button
            type="button"
            onClick={handleExportStockExcel}
            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm"
            title={t('Export compact column-by-column Stock Checking sheet to Excel (.xlsx)')}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> {t('Export Excel')}
          </button>
          <button
            type="button"
            onClick={() => {
              // Strictly read-only snapshot for STOCK CHECK REPORT — never alters stock quantities
              const reportPayload = activeSession
                ? { ...activeSession, items }
                : {
                    sessionNumber: `CHK-${getQatarTodayYmd().replace(/-/g, '')}`,
                    branchId: selectedBranchId,
                    branchName: erpStore.getBranchName(selectedBranchId),
                    createdAt: getQatarNowIso(),
                    checkedByName: currentUser.name,
                    status: 'READ-ONLY SNAPSHOT',
                    totalShortQty: items.reduce((s, i) => s + (i.shortQty || 0), 0),
                    totalExcessQty: items.reduce((s, i) => s + (i.excessQty || 0), 0),
                    items,
                  };
              setPrintStockCheckDoc(reportPayload);
            }}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white border border-slate-300 dark:border-slate-700 text-xs font-bold flex items-center gap-1.5"
            title={t('Open Read-Only A4 Stock Check Report Modal')}
          >
            <FileText className="w-3.5 h-3.5" /> {t('A4 Report')}
          </button>
          {canEditSession && (
            <button
              type="button"
              onClick={handleStartNew}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 dark:bg-slate-700 hover:bg-slate-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <PlayCircle className="w-3.5 h-3.5" /> {t('Load / Reset')}
            </button>
          )}
        </div>
      </div>

      {/* Stock Checking Mode (System Check vs Manual Check) + Column-by-Column Structure Controls */}
      {activeTab === 'count' && (
        <div className="px-2.5 py-2 bg-white dark:bg-slate-800/70 rounded-lg border border-slate-300 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              {t('Check Mode')}:
            </span>
            <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 p-0.5">
              <button
                type="button"
                onClick={() => handleCheckModeSwitch('system')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  checkMode === 'system'
                    ? 'bg-cyan-600 text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                }`}
                title={t('Auto-populate current system stock quantities and allow direct count adjustments')}
              >
                {t('System Check')}
              </button>
              <button
                type="button"
                onClick={() => handleCheckModeSwitch('manual')}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  checkMode === 'manual'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800'
                }`}
                title={t('Leave stock count column completely blank for handwritten PDF/Excel counting')}
              >
                {t('Manual Check')}
              </button>
            </div>
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
              {checkMode === 'system'
                ? t('Auto-filled with current system stock • Edit or scan directly')
                : t('Blank count cells • Ready for manual physical count on PDF / Excel')}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="font-semibold">{t('PDF / Excel Density')}:</span>
              <select
                value={rowsPerColumn}
                onChange={(e) => setRowsPerColumn(Number(e.target.value) || 40)}
                className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-[11px] font-bold text-slate-900 dark:text-white"
                title={t('Rows per column block when exporting dense PDF / Excel sheets')}
              >
                <option value={30}>30 / col</option>
                <option value={35}>35 / col</option>
                <option value={40}>40 / col (80/pg)</option>
                <option value={45}>45 / col (90/pg)</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* Continue Existing Draft Banner */}
      {latestBranchDraft && activeTab === 'count' && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200 font-semibold">
            <Clock className="w-4 h-4 shrink-0" />
            <span>
              {t('Saved Draft found for')} {latestBranchDraft.branchName}: <strong className="font-mono">{latestBranchDraft.sessionNumber}</strong> ({formatQatarDateTime(latestBranchDraft.updatedAt || latestBranchDraft.createdAt)})
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleResumeSession(latestBranchDraft)}
            className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black text-xs"
          >
            {t('Continue Draft')}
          </button>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1.5">
        {[
          { id: 'count', label: t('Physical Counting'), icon: Barcode, show: true },
          { id: 'shortage_bills', label: `${t('Shortage Bills')} (${visibleBills.length})`, icon: FileText, show: true },
          { id: 'excess_report', label: `${t('Stock Excess Report')} (${excessItems.length})`, icon: AlertTriangle, show: true },
          { id: 'history', label: `${t('Session History')} (${branchSessions.length})`, icon: History, show: perms.viewHistory },
        ]
          .filter((tabItem) => tabItem.show)
          .map((tabItem) => {
            const Icon = tabItem.icon;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setActiveTab(tabItem.id as any)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-[11px] font-semibold transition ${
                  activeTab === tabItem.id
                    ? 'bg-cyan-600 text-white'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tabItem.label}
              </button>
            );
          })}
      </div>

      {statusBanner && (
        <div
          className={`px-3 py-2 rounded text-[11px] font-medium flex items-center justify-between gap-2 border ${
            statusBanner.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
              : statusBanner.type === 'info'
              ? 'bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-300 border-cyan-300 dark:border-cyan-700'
              : 'bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 border-rose-300 dark:border-rose-700'
          }`}
        >
          <span>{statusBanner.text}</span>
          <button type="button" onClick={() => setStatusBanner(null)}>
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'count' && (
        <>
          {/* Compact Live KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
            {[
              { label: t('Total Products'), val: summary.totalProducts, cls: 'text-slate-900 dark:text-white' },
              { label: t('System Stock'), val: summary.totalSystemStock, cls: 'text-cyan-700 dark:text-cyan-400' },
              { label: t('Physical Stock'), val: summary.totalPhysicalStock, cls: 'text-indigo-700 dark:text-indigo-400' },
              { label: t('Short Qty'), val: summary.totalShortQty, cls: 'text-rose-600 dark:text-rose-400' },
              { label: t('Excess Qty'), val: summary.totalExcessQty, cls: 'text-amber-600 dark:text-amber-400' },
              { label: t('Stock OK'), val: summary.stockOkCount, cls: 'text-emerald-600 dark:text-emerald-400' },
              { label: t('Not Checked'), val: summary.notCheckedCount, cls: 'text-slate-500 dark:text-slate-400' },
            ].map((k) => (
              <div
                key={k.label}
                className="px-2.5 py-1.5 rounded bg-white dark:bg-slate-800/70 border border-slate-300 dark:border-slate-700 flex items-center justify-between gap-2"
              >
                <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 truncate">{k.label}</span>
                <span className={`text-sm font-bold font-mono tabular-nums ltr-keep ${k.cls}`}>{k.val}</span>
              </div>
            ))}
          </div>

          {/* Compact Scanner & Filter Strip */}
          <div className="p-2.5 bg-white dark:bg-slate-800/60 rounded-lg border border-slate-300 dark:border-slate-700 space-y-2">
            <div className="flex flex-col md:flex-row gap-2">
              {canEditSession && !isSessionLocked && (
                <div className="flex flex-wrap sm:flex-nowrap flex-1 gap-1.5">
                  <div className="relative flex-1 min-w-[180px]">
                    <Barcode className={`w-3.5 h-3.5 text-cyan-600 absolute ${isRtl ? 'right-2.5' : 'left-2.5'} top-2`} />
                    <input
                      id="stockCheckScanInput"
                      type="text"
                      value={scanInput}
                      onChange={(e) => setScanInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleScanCode(scanInput);
                        }
                      }}
                      placeholder={t('Scan Barcode (USB / Bluetooth) or Type Barcode + Enter (1st scan = 1, repeat = +1)...')}
                      className={`w-full ${isRtl ? 'pr-8 pl-2.5' : 'pl-8 pr-2.5'} py-1.5 rounded border border-cyan-400 dark:border-cyan-700 bg-cyan-50/30 dark:bg-slate-900 text-base md:text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-600`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleScanCode(scanInput)}
                    className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-semibold shrink-0"
                  >
                    {t('Count +1')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold flex items-center gap-1 shrink-0"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('Camera Scan')}</span>
                  </button>
                </div>
              )}

              <div className="relative w-full md:w-64">
                <Search className={`w-3.5 h-3.5 text-slate-400 absolute ${isRtl ? 'right-2.5' : 'left-2.5'} top-2`} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('Filter Name, Barcode, Code, Category...')}
                  className={`w-full ${isRtl ? 'pr-8 pl-2.5' : 'pl-8 pr-2.5'} py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-base md:text-xs text-slate-900 dark:text-white`}
                />
              </div>
            </div>

            {/* 8 Compact Filter Buttons */}
            <div className="flex flex-wrap gap-1">
              {(
                [
                  'All Products',
                  'Stock Available',
                  'Stock OK',
                  'Short Stock',
                  'Excess Stock',
                  'No Stock',
                  'Not Checked',
                  'Barcode Scanned',
                ] as CheckFilter[]
              ).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilterMode(f)}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-medium border transition ${
                    filterMode === f
                      ? 'bg-slate-900 dark:bg-cyan-600 text-white border-slate-900 dark:border-cyan-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {t(f)}
                </button>
              ))}
            </div>
          </div>

          {/* Clean & Compact Full-Width Spreadsheet Table View */}
          <div className="bg-white dark:bg-slate-800 print:bg-white border border-slate-300 dark:border-slate-600 rounded-lg overflow-hidden shadow-xs">
            {/* Mobile Card View */}
            <div className="md:hidden p-2 space-y-2 max-h-[calc(100vh-260px)] overflow-y-auto" data-erp-mobile-stock-checking="true">
              {filteredItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">{t('No products match the active filter.')}</div>
              ) : (
                filteredItems.map(({ it, idx }, displayIdx) => {
                  const effectiveDiff = it.physicalCount === null ? null : it.physicalCount - it.systemStock;
                  return (
                    <div key={`${it.module}-${it.itemId}`} className="p-3 rounded-xl bg-white dark:bg-slate-950 border border-pink-200 dark:border-pink-800/60 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-white break-words">
                            {displayIdx + 1}. {formatProductDisplayName(it.productName, it.ram, it.storage)}
                          </div>
                          <div className="text-[10px] font-mono text-pink-700 dark:text-pink-300 break-words">
                            {it.barcode || it.itemCode || '—'}{it.category ? ` · ${it.category}` : ''}
                          </div>
                        </div>
                        <span className={`shrink-0 px-1.5 py-0.5 rounded text-[9.5px] font-bold ${statusPillColor(it.status)}`}>
                          {t(it.status)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 bg-pink-50/50 dark:bg-slate-900/60 rounded-lg p-2">
                        <div className="text-[10.5px] space-y-0.5">
                          {checkMode === 'system' && (
                            <div>{t('System Stock')}: <strong className="font-mono">{it.systemStock}</strong></div>
                          )}
                          <div>
                            {t('Diff')}:{' '}
                            <strong className={`font-mono ${effectiveDiff === null ? 'text-slate-400' : effectiveDiff < 0 ? 'text-rose-600' : effectiveDiff > 0 ? 'text-indigo-600' : 'text-emerald-600'}`}>
                              {effectiveDiff === null ? '—' : effectiveDiff > 0 ? `+${effectiveDiff}` : effectiveDiff}
                            </strong>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={!canEditSession || isSessionLocked || (it.physicalCount ?? 0) <= 0}
                            onClick={() => updateRowCount(idx, Math.max(0, (it.physicalCount ?? 0) - 1))}
                            className="w-8 h-8 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white disabled:opacity-40 flex items-center justify-center"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <NumericInput
                            mode="integer"
                            min={0}
                            disabled={!canEditSession || isSessionLocked}
                            value={it.physicalCount === null ? 0 : it.physicalCount}
                            emptyWhenZero={it.physicalCount === null}
                            placeholder={checkMode === 'manual' ? '' : '—'}
                            onChangeValue={(val) => updateRowCount(idx, val)}
                            className="w-14 text-center py-1 rounded-lg border border-pink-300 dark:border-pink-700 bg-white dark:bg-slate-900 font-mono font-bold text-sm"
                          />
                          <button
                            type="button"
                            disabled={!canEditSession || isSessionLocked}
                            onClick={() => updateRowCount(idx, (it.physicalCount ?? 0) + 1)}
                            className="w-8 h-8 rounded-lg bg-pink-600 text-white disabled:opacity-40 flex items-center justify-center"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            {/* PC Table View */}
            <div className="hidden md:block overflow-auto max-h-[calc(100vh-275px)] min-h-[360px]">
              <table className={`w-full border-collapse bg-white dark:bg-slate-800 print:bg-white text-[11px] leading-tight ${isRtl ? 'text-right' : 'text-left'}`}>
                <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-700 print:bg-slate-100 text-slate-800 dark:text-slate-100 print:text-black">
                  <tr>
                    <th className="border border-slate-300 dark:border-slate-600 px-1.5 py-1.5 font-semibold w-9 text-center">{t('S.N.')}</th>
                    <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold whitespace-nowrap">{t('Item Code / Barcode')}</th>
                    <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold">{t('Product Name')}</th>
                    <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold whitespace-nowrap">{t('Category')}</th>
                    {checkMode === 'system' && (
                      <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold whitespace-nowrap ${isRtl ? 'text-left' : 'text-right'}`}>{t('System Stock')}</th>
                    )}
                    <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold whitespace-nowrap ${isRtl ? 'text-left' : 'text-right'}`}>{t('Cost Price')}</th>
                    <th className="border border-slate-300 dark:border-slate-600 px-1.5 py-1.5 font-semibold text-center whitespace-nowrap">{t('Physical Count')}</th>
                    <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold whitespace-nowrap ${isRtl ? 'text-left' : 'text-right'}`}>{t('Diff')}</th>
                    <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold whitespace-nowrap ${isRtl ? 'text-left' : 'text-right'}`}>{t('Short Qty')}</th>
                    <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold whitespace-nowrap ${isRtl ? 'text-left' : 'text-right'}`}>{t('Excess Qty')}</th>
                    <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold whitespace-nowrap ${isRtl ? 'text-left' : 'text-right'}`}>{t('Stock Status')}</th>
                    <th className="border border-slate-300 dark:border-slate-600 px-1.5 py-1.5 font-semibold text-center w-16 no-print">{t('Actions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={checkMode === 'system' ? 12 : 11} className="border border-slate-300 dark:border-slate-600 px-4 py-8 text-center text-slate-500 dark:text-slate-300">
                        {t('No products match the active filter.')}
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map(({ it, idx }, displayIdx) => {
                      const effectiveDiff =
                        it.physicalCount === null ? null : it.physicalCount - it.systemStock;
                      return (
                        <tr
                          key={`${it.module}-${it.itemId}`}
                          tabIndex={0}
                          data-erp-nav-row="true"
                          onDoubleClick={() =>
                            setDetailsModalTarget({
                              itemId: it.itemId,
                              module: it.module,
                              initialTab: 'purchases',
                              readOnly: true,
                            })
                          }
                          title={t('Double-click row for Read-Only Stock & Purchase Details')}
                          onKeyDown={(e) => {
                            if (e.key === 'F2' && !isSupervisor) {
                              e.preventDefault();
                              setDetailsModalTarget({
                                itemId: it.itemId,
                                module: it.module,
                                initialTab: 'edit',
                                readOnly: false,
                              });
                            }
                          }}
                          className="cursor-pointer odd:bg-white even:bg-slate-50 dark:odd:bg-slate-800 dark:even:bg-slate-700/45 print:bg-white hover:bg-cyan-50/80 dark:hover:bg-cyan-900/35"
                        >
                          <td className="border border-slate-300 dark:border-slate-600 px-1.5 py-0.5 font-mono text-center text-slate-600 dark:text-slate-300 print:text-black">
                            {displayIdx + 1}
                          </td>
                          <td className="border border-slate-300 dark:border-slate-600 px-2 py-0.5 font-mono text-slate-700 dark:text-slate-200 print:text-black whitespace-nowrap ltr-keep">
                            <span>{it.barcode || it.itemCode || '—'}</span>
                            {it.itemCode && it.barcode && it.itemCode !== it.barcode && (
                              <span className="ms-1.5 text-[10px] text-slate-400 dark:text-slate-400">
                                {it.itemCode}
                              </span>
                            )}
                          </td>
                          <td className="border border-slate-300 dark:border-slate-600 px-2 py-0.5 max-w-[320px]">
                            <div className="flex items-baseline gap-1.5 truncate">
                              <span className="font-medium text-slate-900 dark:text-slate-100 print:text-black truncate">
                                {formatProductDisplayName(it.productName, it.ram, it.storage)}
                              </span>
                              {it.scanCount > 0 && (
                                <span className="text-[10px] font-mono font-semibold text-cyan-700 dark:text-cyan-300 shrink-0">
                                  ×{it.scanCount}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="border border-slate-300 dark:border-slate-600 px-2 py-0.5 text-[10.5px] text-slate-600 dark:text-slate-300 whitespace-nowrap max-w-[140px] truncate">
                            {it.category || '—'}
                          </td>
                          {checkMode === 'system' && (
                            <td className={`border border-slate-300 dark:border-slate-600 px-2 py-0.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-medium text-slate-800 dark:text-slate-100 print:text-black`}>
                              {it.systemStock}
                            </td>
                          )}
                          <td className={`border border-slate-300 dark:border-slate-600 px-2 py-0.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums text-slate-700 dark:text-slate-200 print:text-black whitespace-nowrap ltr-keep`}>
                            {(() => {
                              const autoCode =
                                it.priceCode ||
                                (it.costPrice > 0 ? erpStore.generatePriceCodeForCost(it.costPrice).priceCode : '');
                              if (canSeeCost) {
                                return (
                                  <span>
                                    QAR {it.costPrice.toFixed(2)}
                                    {autoCode && (
                                      <span className="ms-1 text-[9.5px] font-bold text-amber-700 dark:text-amber-300">
                                        {autoCode}
                                      </span>
                                    )}
                                  </span>
                                );
                              }
                              return (
                                <span className="font-bold text-amber-700 dark:text-amber-300">
                                  {MASKED_COST_TEXT}
                                  {canViewPricePoints && autoCode ? (
                                    <span className="ms-1 text-[9.5px] font-bold">{autoCode}</span>
                                  ) : null}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="border border-slate-300 dark:border-slate-600 px-1.5 py-0.5">
                            <div className="flex items-center justify-center gap-1">
                              {checkMode === 'system' && (
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  disabled={!canEditSession || isSessionLocked || (it.physicalCount ?? 0) <= 0}
                                  onClick={() => updateRowCount(idx, Math.max(0, (it.physicalCount ?? 0) - 1))}
                                  className="w-5 h-5 rounded bg-slate-200 dark:bg-slate-600 hover:bg-slate-300 dark:hover:bg-slate-500 text-slate-800 dark:text-white disabled:opacity-40 flex items-center justify-center shrink-0"
                                >
                                  <Minus className="w-2.5 h-2.5" />
                                </button>
                              )}
                              <NumericInput
                                mode="integer"
                                min={0}
                                disabled={!canEditSession || isSessionLocked}
                                value={it.physicalCount === null ? 0 : it.physicalCount}
                                emptyWhenZero={it.physicalCount === null}
                                placeholder={checkMode === 'manual' ? '' : '—'}
                                onChangeValue={(val) => updateRowCount(idx, val)}
                                inputRef={(el) => {
                                  countInputRefs.current[displayIdx] = el;
                                }}
                                onFocus={(e) => e.currentTarget.select()}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    focusCountInput(e.shiftKey ? displayIdx - 1 : displayIdx + 1);
                                  } else if (e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    focusCountInput(displayIdx + 1);
                                  } else if (e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    focusCountInput(displayIdx - 1);
                                  } else if (e.key === 'Tab') {
                                    const nextIdx = e.shiftKey ? displayIdx - 1 : displayIdx + 1;
                                    if (nextIdx >= 0 && nextIdx < filteredItems.length) {
                                      e.preventDefault();
                                      focusCountInput(nextIdx);
                                    }
                                  }
                                }}
                                className="w-16 text-center py-0.5 rounded border border-slate-300 dark:border-slate-500 bg-white dark:bg-slate-900/75 text-slate-900 dark:text-white font-mono font-semibold text-[11px] focus:outline-none focus:ring-1 focus:ring-cyan-500 focus:border-cyan-500"
                              />
                              {checkMode === 'system' && (
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  disabled={!canEditSession || isSessionLocked}
                                  onClick={() => updateRowCount(idx, (it.physicalCount ?? 0) + 1)}
                                  className="w-5 h-5 rounded bg-cyan-600 hover:bg-cyan-500 text-white disabled:opacity-40 flex items-center justify-center shrink-0"
                                >
                                  <Plus className="w-2.5 h-2.5" />
                                </button>
                              )}
                            </div>
                          </td>
                          <td
                            className={`border border-slate-300 dark:border-slate-600 px-2 py-0.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-semibold ${
                              effectiveDiff === null
                                ? 'text-slate-400 dark:text-slate-500'
                                : effectiveDiff < 0
                                ? 'text-rose-600 dark:text-rose-300'
                                : effectiveDiff > 0
                                ? 'text-indigo-600 dark:text-indigo-300'
                                : 'text-emerald-600 dark:text-emerald-300'
                            }`}
                          >
                            {effectiveDiff === null
                              ? '—'
                              : effectiveDiff > 0
                              ? `+${effectiveDiff}`
                              : effectiveDiff}
                          </td>
                          <td className={`border border-slate-300 dark:border-slate-600 px-2 py-0.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-semibold text-rose-600 dark:text-rose-300`}>
                            {it.shortQty}
                          </td>
                          <td className={`border border-slate-300 dark:border-slate-600 px-2 py-0.5 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-semibold text-indigo-600 dark:text-indigo-300`}>
                            {it.excessQty}
                          </td>
                          <td className={`border border-slate-300 dark:border-slate-600 px-2 py-0.5 whitespace-nowrap ${isRtl ? 'text-left' : 'text-right'}`}>
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${statusPillColor(it.status)}`}>
                              {t(it.status)}
                            </span>
                          </td>
                          <td className="border border-slate-300 dark:border-slate-600 px-1.5 py-0.5 text-center no-print">
                            <div className="inline-flex items-center justify-center gap-1">
                              {!isSupervisor && (
                                <button
                                  type="button"
                                  tabIndex={-1}
                                  onClick={() =>
                                    setDetailsModalTarget({
                                      itemId: it.itemId,
                                      module: it.module,
                                      initialTab: 'edit',
                                      readOnly: false,
                                    })
                                  }
                                  title={t('Edit Product (F2)')}
                                  className="p-1 rounded bg-slate-100 dark:bg-slate-700 hover:bg-amber-50 dark:hover:bg-amber-900/50 text-amber-700 dark:text-amber-300 border border-slate-300 dark:border-slate-600"
                                >
                                  <Edit3 className="w-3 h-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => openUnifiedStickerForRow(it)}
                                title={t('Print Barcode')}
                                className="p-1 rounded bg-slate-100 dark:bg-slate-700 hover:bg-cyan-50 dark:hover:bg-cyan-900/50 text-cyan-700 dark:text-cyan-300 border border-slate-300 dark:border-slate-600"
                              >
                                <Printer className="w-3 h-3" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Compact Session Footer Action Bar — Enforces Action Permissions */}
          {!isSupervisor && (
            <div className="p-2.5 bg-white dark:bg-slate-800/60 rounded-lg border border-slate-300 dark:border-slate-700 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
              <input
                type="text"
                disabled={isSessionLocked}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('Session notes / remarks (optional)...')}
                className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-base md:text-xs"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {perms.saveDraft && !isSessionLocked && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSaveSession('draft')}
                    className="px-3 py-1.5 rounded bg-slate-700 hover:bg-slate-600 text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Save className="w-3.5 h-3.5" /> {t('Save Draft')}
                  </button>
                )}
                {perms.save && !isSessionLocked && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSaveSession('complete')}
                    className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> {t('Save / Complete')}
                  </button>
                )}
                {perms.submitForApproval && !isSessionLocked && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSaveSession('submit')}
                    className="px-3 py-1.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Send className="w-3.5 h-3.5" /> {t('Submit for Approval')}
                  </button>
                )}
                {(perms.save || perms.submitForApproval) && (
                  <button
                    type="button"
                    disabled={busy || summary.totalShortQty === 0}
                    onClick={handleGenerateShortageBill}
                    className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <FileText className="w-3.5 h-3.5" /> {t('GENERATE SHORTAGE BILL')}
                  </button>
                )}
                {activeSession && perms.viewHistory && (
                  <button
                    type="button"
                    onClick={() => setHistoryModalSession(activeSession)}
                    className="px-2.5 py-1.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-[11px] font-semibold flex items-center gap-1"
                  >
                    <History className="w-3.5 h-3.5" /> {t('History')}
                  </button>
                )}
                {activeSession && perms.cancel && !isSessionLocked && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setCancelReason('');
                      setCancelModalSession(activeSession);
                    }}
                    className="px-2.5 py-1.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-700 text-[11px] font-semibold flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" /> {t('Cancel')}
                  </button>
                )}
                {activeSession && perms.reject && !isSessionLocked && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRejectReason('');
                      setRejectModalSession(activeSession);
                    }}
                    className="px-2.5 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> {t('Reject')}
                  </button>
                )}
                {activeSession && perms.approve && !activeSession.adjustmentApproved && activeSession.status !== 'cancelled' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleApproveAdjustment(activeSession.id)}
                    className="px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" /> {t('Approve Stock Adjustment')}
                  </button>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {/* Stock Shortage Bills Tab */}
      {activeTab === 'shortage_bills' && (
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row justify-between gap-2 bg-white dark:bg-slate-800/60 p-2.5 rounded-lg border border-slate-300 dark:border-slate-700">
            <div className="relative flex-1 max-w-md">
              <Search className={`w-3.5 h-3.5 text-slate-400 absolute ${isRtl ? 'right-2.5' : 'left-2.5'} top-2`} />
              <input
                type="text"
                value={billSearch}
                onChange={(e) => setBillSearch(e.target.value)}
                placeholder={t('Search Shortage Bill #, Branch, Date, Product...')}
                className={`w-full ${isRtl ? 'pr-8 pl-2.5' : 'pl-8 pr-2.5'} py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-base md:text-xs`}
              />
            </div>
          </div>

          <div className="md:hidden space-y-2" data-erp-mobile-shortage-bills="true">
            {visibleBills.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 bg-white dark:bg-slate-900 rounded-xl border border-pink-200">{t('No Stock Shortage Bills found.')}</div>
            ) : (
              visibleBills.map((bill) => (
                <div key={bill.id} className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800/60 space-y-1.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono font-black text-rose-700 dark:text-rose-400">{bill.billNumber}</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">{bill.branchName} · {bill.sessionNumber}</div>
                    </div>
                    <span className="shrink-0 font-mono font-bold">{bill.totalShortQty} PCS</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-pink-700 dark:text-pink-300">
                      {canSeeCost ? `QAR ${bill.totalShortValue.toFixed(2)}` : MASKED_COST_TEXT}
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveBillModal(bill)}
                      className="px-3 py-1 rounded-lg bg-pink-600 hover:bg-pink-500 text-white text-[11px] font-bold"
                    >
                      {t('View / Print')}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <div className="hidden md:block bg-white dark:bg-slate-800 print:bg-white border border-slate-300 dark:border-slate-600 rounded-lg overflow-auto max-h-[calc(100vh-240px)]">
            <table className={`w-full border-collapse bg-white dark:bg-slate-800 print:bg-white text-[11px] leading-tight ${isRtl ? 'text-right' : 'text-left'}`}>
              <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-700 print:bg-slate-100 text-slate-800 dark:text-slate-100 print:text-black">
                <tr>
                  <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold">{t('Bill No')}</th>
                  <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold">{t('Session')}</th>
                  <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold">{t('Branch')}</th>
                  <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold">{t('Prepared By')}</th>
                  <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold ${isRtl ? 'text-left' : 'text-right'}`}>{t('Short Qty')}</th>
                  <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold ${isRtl ? 'text-left' : 'text-right'}`}>{t('Grand Total')}</th>
                  <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold">{t('Status')}</th>
                  <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 font-semibold ${isRtl ? 'text-left' : 'text-right'}`}>{t('Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {visibleBills.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="border border-slate-300 dark:border-slate-600 px-4 py-8 text-center text-slate-500 dark:text-slate-300">
                      {t('No Stock Shortage Bills found.')}
                    </td>
                  </tr>
                ) : (
                  visibleBills.map((bill) => (
                    <tr
                      key={bill.id}
                      tabIndex={0}
                      data-erp-nav-row="true"
                      className="odd:bg-white even:bg-slate-50 dark:odd:bg-slate-800 dark:even:bg-slate-700/45 print:bg-white hover:bg-cyan-50/80 dark:hover:bg-cyan-900/35"
                    >
                      <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 font-mono font-semibold text-rose-700 dark:text-rose-400 whitespace-nowrap">{bill.billNumber}</td>
                      <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 font-mono whitespace-nowrap">{bill.sessionNumber}</td>
                      <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 whitespace-nowrap">{bill.branchName}</td>
                      <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 whitespace-nowrap">{bill.createdByName}</td>
                      <td className={`border border-slate-300 dark:border-slate-700 px-2 py-1 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-semibold ltr-keep`}>{bill.totalShortQty} PCS</td>
                      <td className={`border border-slate-300 dark:border-slate-700 px-2 py-1 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-semibold ltr-keep`}>
                        {canSeeCost ? `QAR ${bill.totalShortValue.toFixed(2)}` : MASKED_COST_TEXT}
                      </td>
                      <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 whitespace-nowrap">
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                          {t(bill.status)}
                        </span>
                      </td>
                      <td className={`border border-slate-300 dark:border-slate-700 px-2 py-1 whitespace-nowrap ${isRtl ? 'text-left' : 'text-right'}`}>
                        <div className={`flex items-center ${isRtl ? 'justify-start' : 'justify-end'} gap-1`}>
                          <button
                            type="button"
                            onClick={() => setActiveBillModal(bill)}
                            className="px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10.5px] font-semibold"
                          >
                            {t('View / Print')}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Separate Stock Excess Report */}
      {activeTab === 'excess_report' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between bg-white dark:bg-slate-800/60 p-2.5 rounded-lg border border-slate-300 dark:border-slate-700">
            <div>
              <h3 className="text-xs font-bold text-slate-900 dark:text-white">{t('STOCK EXCESS REPORT')}</h3>
              <p className="text-[11px] text-slate-500">
                {t('Separate from Shortage Bills — lists only products where Physical Count exceeds System Stock.')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <DocumentActionBar
                compact
                getTargetElement={() => excessTableRef.current}
                documentNumber={`Stock-Excess-${getQatarTodayYmd()}`}
                branchName={erpStore.activeBranchId === 'ALL' ? 'All-Branches' : erpStore.getBranchName(erpStore.activeBranchId)}
                documentTitle="Stock Excess Report"
                pdfFormat="a4-landscape"
                whatsappMessage={`${erpStore.settings.shopNameEn} — Stock Excess Report (${excessItems.length} items)`}
                onPrint={() =>
                  printElementInHiddenIframe(excessTableRef.current, {
                    title: 'Stock-Excess-Report',
                    pageCss: 'size: A4 landscape; margin: 8mm;',
                    dir: 'ltr',
                  })
                }
              />
            </div>
          </div>

          <div ref={excessTableRef} className="bg-white dark:bg-slate-800 print:bg-white border border-slate-300 dark:border-slate-600 rounded-lg overflow-auto max-h-[calc(100vh-240px)]">
            <UnifiedPrintHeader
              printOnly
              documentTitle={t('Excess Stock Verification Report')}
              branchId={selectedBranchId}
              className="p-3"
            />
            <div className="md:hidden p-2 space-y-2" data-erp-mobile-excess-report="true">
              {excessItems.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">{t('No excess stock quantities detected in the active session.')}</div>
              ) : (
                excessItems.map((it, idx) => (
                  <div key={it.itemId} className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800/60 space-y-1 text-xs">
                    <div className="font-bold text-slate-900 dark:text-white break-words">{idx + 1}. {it.productName}</div>
                    <div className="text-[10px] font-mono text-pink-700 dark:text-pink-300">{it.barcode}</div>
                    <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono bg-pink-50/50 dark:bg-slate-950 p-2 rounded-lg">
                      <div><span className="font-sans text-slate-500 block">Sys</span><strong>{it.systemStock}</strong></div>
                      <div><span className="font-sans text-slate-500 block">Phy</span><strong>{it.physicalCount}</strong></div>
                      <div><span className="font-sans text-slate-500 block">Excess</span><strong className="text-indigo-600">{it.excessQty}</strong></div>
                    </div>
                  </div>
                ))
              )}
            </div>
            <table className={`hidden md:table w-full border-collapse bg-white dark:bg-slate-800 print:bg-white text-[11px] leading-tight ${isRtl ? 'text-right' : 'text-left'}`}>
              <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-700 print:bg-slate-100 text-slate-800 dark:text-slate-100 print:text-black">
                <tr>
                  <th className="border border-slate-300 dark:border-slate-600 px-1.5 py-1.5 w-9 text-center">{t('S.N.')}</th>
                  <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5">{t('Barcode')}</th>
                  <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5">{t('Product Name')}</th>
                  <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('System Stock')}</th>
                  <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Physical Stock')}</th>
                  <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Excess Qty')}</th>
                  <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Cost Price')}</th>
                  <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Excess Amount')}</th>
                </tr>
              </thead>
              <tbody>
                {excessItems.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="border border-slate-300 dark:border-slate-600 px-4 py-8 text-center text-slate-500 dark:text-slate-300">
                      {t('No excess stock quantities detected in the active session.')}
                    </td>
                  </tr>
                ) : (
                  excessItems.map((it, idx) => (
                    <tr
                      key={it.itemId}
                      tabIndex={0}
                      data-erp-nav-row="true"
                      className="odd:bg-white even:bg-slate-50 dark:odd:bg-slate-800 dark:even:bg-slate-700/45 print:bg-white hover:bg-cyan-50/80 dark:hover:bg-cyan-900/35"
                    >
                      <td className="border border-slate-300 dark:border-slate-600 px-1.5 py-1 font-mono text-center">{idx + 1}</td>
                      <td className="border border-slate-300 dark:border-slate-600 px-2 py-1 font-mono whitespace-nowrap ltr-keep">{it.barcode}</td>
                      <td className="border border-slate-300 dark:border-slate-600 px-2 py-1 font-medium">{it.productName}</td>
                      <td className={`border border-slate-300 dark:border-slate-600 px-2 py-1 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums`}>{it.systemStock}</td>
                      <td className={`border border-slate-300 dark:border-slate-600 px-2 py-1 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums`}>{it.physicalCount}</td>
                      <td className={`border border-slate-300 dark:border-slate-600 px-2 py-1 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-semibold text-indigo-600 dark:text-indigo-300`}>{it.excessQty}</td>
                      <td className={`border border-slate-300 dark:border-slate-600 px-2 py-1 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums whitespace-nowrap ltr-keep`}>
                        {canSeeCost ? `QAR ${it.costPrice.toFixed(2)}` : MASKED_COST_TEXT}
                      </td>
                      <td className={`border border-slate-300 dark:border-slate-600 px-2 py-1 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-semibold whitespace-nowrap ltr-keep`}>
                        {canSeeCost ? `QAR ${(it.excessQty * it.costPrice).toFixed(2)}` : MASKED_COST_TEXT}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Session History Tab */}
      {activeTab === 'history' && perms.viewHistory && (
        <>
        <div className="md:hidden space-y-2" data-erp-mobile-stock-history-sessions="true">
          {branchSessions.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 bg-white dark:bg-slate-900 rounded-xl border border-pink-200">{t('No saved Stock Checking sessions yet.')}</div>
          ) : (
            branchSessions.map((s) => (
              <div key={s.id} className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800/60 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono font-black text-pink-700 dark:text-pink-300">{s.sessionNumber}</div>
                    <div className="text-[11px] font-semibold">{s.branchName}</div>
                    <div className="text-[10px] font-mono text-slate-500">{formatQatarDateTime(s.createdAt)}</div>
                  </div>
                  <span className="shrink-0 px-1.5 py-0.5 rounded bg-pink-50 dark:bg-pink-950 text-pink-800 dark:text-pink-200 text-[9.5px] font-bold uppercase">
                    {t(s.status.replace('_', ' '))}
                  </span>
                </div>
                <div className="flex gap-3 font-mono text-[11px]">
                  <span className="text-rose-600 font-bold">{t('Short')}: {s.totalShortQty}</span>
                  <span className="text-indigo-600 font-bold">{t('Excess')}: {s.totalExcessQty}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleResumeSession(s)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-pink-600 text-white text-[11px] font-bold"
                  >
                    {s.status === 'draft' ? t('Continue Draft') : t('Open')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPrintStockCheckDoc(s)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <Printer className="w-3 h-3" /> {t('Print Report')}
                  </button>
                  {!isReadOnly && (!s.adjustmentApproved || isAdmin) && (
                    <button
                      type="button"
                      onClick={() => setDeleteConfirmSession(s)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" /> {t('Delete')}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
        <div className="hidden md:block bg-white dark:bg-slate-800 print:bg-white border border-slate-300 dark:border-slate-600 rounded-lg overflow-auto max-h-[calc(100vh-220px)]">
          <table className={`w-full border-collapse bg-white dark:bg-slate-800 print:bg-white text-[11px] leading-tight ${isRtl ? 'text-right' : 'text-left'}`}>
            <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-700 print:bg-slate-100 text-slate-800 dark:text-slate-100 print:text-black">
              <tr>
                <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5">{t('Session #')}</th>
                <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5">{t('Branch')}</th>
                <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5">{t('Date & Time (Qatar)')}</th>
                <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5">{t('Checked By')}</th>
                <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Short')}</th>
                <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Excess')}</th>
                <th className="border border-slate-300 dark:border-slate-600 px-2 py-1.5">{t('Status')}</th>
                <th className={`border border-slate-300 dark:border-slate-600 px-2 py-1.5 ${isRtl ? 'text-left' : 'text-right'}`}>{t('Actions')}</th>
              </tr>
            </thead>
            <tbody>
              {branchSessions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="border border-slate-300 dark:border-slate-600 px-4 py-8 text-center text-slate-500 dark:text-slate-300">
                    {t('No saved Stock Checking sessions yet.')}
                  </td>
                </tr>
              ) : (
                branchSessions.map((s) => (
                  <tr
                    key={s.id}
                    tabIndex={0}
                    data-erp-nav-row="true"
                    className="odd:bg-white even:bg-slate-50 dark:odd:bg-slate-800 dark:even:bg-slate-700/45 print:bg-white hover:bg-cyan-50/80 dark:hover:bg-cyan-900/35"
                  >
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 font-mono font-semibold text-cyan-700 dark:text-cyan-400 whitespace-nowrap">{s.sessionNumber}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 whitespace-nowrap">{s.branchName}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 font-mono whitespace-nowrap">{formatQatarDateTime(s.createdAt)}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 whitespace-nowrap">
                      {s.checkedByName} ({translateRole(s.checkedByRole)})
                    </td>
                    <td className={`border border-slate-300 dark:border-slate-700 px-2 py-1 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-semibold text-rose-600`}>{s.totalShortQty}</td>
                    <td className={`border border-slate-300 dark:border-slate-700 px-2 py-1 ${isRtl ? 'text-left' : 'text-right'} font-mono tabular-nums font-semibold text-indigo-600`}>{s.totalExcessQty}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 whitespace-nowrap">
                      <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-[10px] font-semibold uppercase">
                        {t(s.status.replace('_', ' '))}
                        {s.adjustmentApproved ? ` · ${t('ADJUSTED')}` : ''}
                      </span>
                    </td>
                    <td className={`border border-slate-300 dark:border-slate-700 px-2 py-1 whitespace-nowrap ${isRtl ? 'text-left' : 'text-right'}`}>
                      <div className={`flex flex-wrap items-center ${isRtl ? 'justify-start' : 'justify-end'} gap-1`}>
                        <button
                          type="button"
                          onClick={() => handleResumeSession(s)}
                          className="px-2 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[10.5px] font-semibold"
                        >
                          {s.status === 'draft' ? t('Continue Draft') : t('Open')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPrintStockCheckDoc(s)}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-[11px] font-bold inline-flex items-center gap-1"
                          title={t('Print Read-Only STOCK CHECK REPORT (A4)')}
                        >
                          <Printer className="w-3 h-3" /> {t('Print Report')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryModalSession(s)}
                          className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold"
                        >
                          {t('Audit Log')}
                        </button>
                        {perms.reject && !s.adjustmentApproved && s.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => {
                              setRejectReason('');
                              setRejectModalSession(s);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold"
                          >
                            {t('Reject')}
                          </button>
                        )}
                        {perms.approve && !s.adjustmentApproved && s.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => handleApproveAdjustment(s.id)}
                            className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold"
                          >
                            {t('Approve Adjustment')}
                          </button>
                        )}
                        {!isReadOnly && (!s.adjustmentApproved || isAdmin) && (
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmSession(s)}
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold inline-flex items-center gap-1"
                            title={t('Delete Stock Checking Session')}
                          >
                            <Trash2 className="w-3 h-3" /> {t('Delete')}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        </>
      )}

      {/* Delete Stock Checking Session Confirmation Modal */}
      {deleteConfirmSession && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 no-print">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">{t('Delete Stock Checking?')}</h3>
                <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {deleteConfirmSession.sessionNumber} · {deleteConfirmSession.branchName}
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {t('This will remove this Stock Checking session from the list. Live product stock will not be changed.')}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={deletingSession}
                onClick={() => setDeleteConfirmSession(null)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                disabled={deletingSession}
                onClick={() => void handleConfirmDeleteSession()}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
              >
                <Trash2 className="w-3.5 h-3.5" /> {deletingSession ? t('Deleting...') : t('Delete')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Approval History Timeline Modal */}
      {historyModalSession && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col shadow-2xl overflow-hidden text-xs">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-cyan-600" />
                {t('Approval & Action History')} — {historyModalSession.sessionNumber}
              </h3>
              <button type="button" onClick={() => setHistoryModalSession(null)}>
                <X className="w-5 h-5 text-slate-400" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2.5">
              {(historyModalSession.approvalHistory || []).length === 0 ? (
                <p className="text-slate-500 text-center py-6">{t('No workflow actions recorded yet.')}</p>
              ) : (
                (historyModalSession.approvalHistory || []).map((h) => (
                  <div key={h.id} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-black uppercase text-cyan-700 dark:text-cyan-300">{t(h.action.replace('_', ' '))}</span>
                      <span className="font-mono text-[10px] text-slate-500">{formatQatarDateTime(h.timestamp)}</span>
                    </div>
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      {t('By')}: {h.performedBy} ({translateRole(h.role)})
                    </div>
                    {(h.reason || h.notes) && (
                      <div className="text-slate-600 dark:text-slate-400">
                        {h.reason || h.notes}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Reject Stock Check Modal (Mandatory Reason) */}
      {rejectModalSession && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <form onSubmit={handleConfirmReject} className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs shadow-2xl">
            <h3 className="text-sm font-black text-amber-700 dark:text-amber-400">
              {t('Reject Stock Check')} — {rejectModalSession.sessionNumber}
            </h3>
            <p className="text-slate-600 dark:text-slate-300">
              {t('Enter a mandatory reason so the branch operator knows why verification was rejected.')}
            </p>
            <textarea
              required
              rows={3}
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder={t('Mandatory rejection reason...')}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base md:text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectModalSession(null)} className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">
                {t('Close')}
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-black">
                {t('Confirm Reject')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cancel Stock Check Modal */}
      {cancelModalSession && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <form onSubmit={handleConfirmCancel} className="bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded-2xl w-full max-w-md p-5 space-y-3 text-xs shadow-2xl">
            <h3 className="text-sm font-black text-rose-700 dark:text-rose-400">
              {t('Cancel Stock Check')} — {cancelModalSession.sessionNumber}
            </h3>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder={t('Optional cancellation reason...')}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-base md:text-xs"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCancelModalSession(null)} className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 font-bold">
                {t('Keep Sheet')}
              </button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black">
                {t('Confirm Cancel')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Shortage Bill Modal */}
      {activeBillModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <UnifiedPrintModalChrome
              documentTitle={`STOCK SHORTAGE BILL · ${activeBillModal.billNumber}`}
              branchTitle={activeBillModal.branchName}
              branchId={activeBillModal.branchId || selectedBranchId}
              currentUser={currentUser}
              activePaperLabel="A4"
              formatOptions={[{ id: 'A4', label: 'A4 Sheet' }]}
              activeFormatId="A4"
              onSelectFormat={() => {}}
              onTestPrint={() =>
                printElementInHiddenIframe(shortageBillRef.current, {
                  title: activeBillModal.billNumber,
                  pageCss: 'size: A4 portrait; margin: 10mm;',
                  dir: 'ltr',
                })
              }
              onPrint={() =>
                printElementInHiddenIframe(shortageBillRef.current, {
                  title: activeBillModal.billNumber,
                  pageCss: 'size: A4 portrait; margin: 10mm;',
                  dir: 'ltr',
                })
              }
              extraRightControls={
                <DocumentActionBar
                  compact
                  getTargetElement={() => shortageBillRef.current}
                  documentNumber={activeBillModal.billNumber}
                  branchName={activeBillModal.branchName}
                  documentTitle="Stock Shortage Bill"
                  pdfFormat="a4"
                  whatsappMessage={`${erpStore.settings.shopNameEn} — Stock Shortage Bill ${activeBillModal.billNumber} (${activeBillModal.branchName})`}
                  onPrint={() =>
                    printElementInHiddenIframe(shortageBillRef.current, {
                      title: activeBillModal.billNumber,
                      pageCss: 'size: A4 portrait; margin: 10mm;',
                      dir: 'ltr',
                    })
                  }
                />
              }
              onClose={() => setActiveBillModal(null)}
            />

            <div ref={shortageBillRef} dir="ltr" data-erp-print-surface="true" className="erp-common-print-doc p-6 overflow-y-auto space-y-5 bg-white text-slate-900">
              <UnifiedPrintHeader
                documentTitle="MY ERP SHOP – STOCK SHORTAGE BILL"
                branchId={activeBillModal.branchId || selectedBranchId}
                rightMeta={
                  <>
                    <div><strong>Bill No:</strong> {activeBillModal.billNumber}</div>
                    <div><strong>Session Ref:</strong> {activeBillModal.sessionNumber}</div>
                    <div><strong>Date (Qatar):</strong> {formatQatarDateTime(activeBillModal.createdAt)}</div>
                    <div><strong>Status:</strong> {activeBillModal.status}</div>
                    <div><strong>Prepared By:</strong> {activeBillModal.createdByName}</div>
                    {activeBillModal.approvedBy && <div><strong>Approved By:</strong> {activeBillModal.approvedBy}</div>}
                  </>
                }
              />

              <table className="w-full text-xs border-collapse border border-slate-300">
                <thead className="bg-[#781239]/10 text-[#781239]">
                  <tr>
                    <th className="border border-slate-300 px-2.5 py-2 text-left">S.N.</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left">Barcode</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-left">Product Name</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-right">System</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-right">Physical</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-right">Short Qty</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-right">Unit Cost</th>
                    <th className="border border-slate-300 px-2.5 py-2 text-right">Total (QAR)</th>
                  </tr>
                </thead>
                <tbody>
                  {activeBillModal.items.map((it, idx) => (
                    <tr key={it.itemId}>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-mono">{idx + 1}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-mono">{it.barcode}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">{it.productName}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">{it.systemStock}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">{it.physicalCount}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-bold text-rose-700">{it.shortQty}</td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono">
                        {canSeeCost ? it.costPrice.toFixed(2) : MASKED_COST_TEXT}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-1.5 text-right font-mono font-bold">
                        {canSeeCost ? it.shortValue.toFixed(2) : MASKED_COST_TEXT}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 font-bold">
                  <tr>
                    <td colSpan={5} className="border border-slate-300 px-2.5 py-2 text-right">
                      TOTAL SHORTAGE QUANTITY & GRAND TOTAL:
                    </td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right font-mono text-rose-700">
                      {activeBillModal.totalShortQty} PCS
                    </td>
                    <td className="border border-slate-300 px-2.5 py-2" />
                    <td className="border border-slate-300 px-2.5 py-2 text-right font-mono text-rose-700">
                      {canSeeCost ? `QAR ${activeBillModal.totalShortValue.toFixed(2)}` : MASKED_COST_TEXT}
                    </td>
                  </tr>
                </tfoot>
              </table>

              {/* Workflow Status Actions */}
              {(isAdmin || perms.approve) && (
                <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center gap-2 print:hidden">
                  <span className="text-xs font-bold text-slate-600">Update Bill Status:</span>
                  {(
                    [
                      'Approved',
                      'Submitted to Company',
                      'Company Payment Received',
                      'Closed',
                    ] as StockShortageBillStatus[]
                  ).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={activeBillModal.status === st}
                      onClick={async () => {
                        const updated = await erpStore.updateStockShortageBillStatus(activeBillModal.id, st, currentUser);
                        setActiveBillModal({ ...updated });
                      }}
                      className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-bold"
                    >
                      Mark {st}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Continuous Camera / USB Scanner Modal */}
      <BarcodeScannerModal
        isOpen={scannerOpen}
        onClose={() => setScannerOpen(false)}
        continuousMode={true}
        scanTitle="Stock Checking — Continuous Barcode Scanner"
        onRawCodeDetected={(code) => handleScanCode(code)}
        onItemDetected={(item) => handleScanCode(item.code)}
      />

      <QuickUnifiedBarcodeModal
        item={barcodeStickerTarget}
        onClose={() => setBarcodeStickerTarget(null)}
        canViewPricePoints={canViewPricePoints}
        currentUser={currentUser}
        defaultCopies={1}
      />

      {printStockCheckDoc && (
        <InvoiceModal
          invoice={printStockCheckDoc}
          type="stock_check"
          initialPrintFormat="a4"
          currentUser={currentUser}
          onClose={() => setPrintStockCheckDoc(null)}
        />
      )}

      {detailsModalTarget && (
        <ProductStockDetailsModal
          itemId={detailsModalTarget.itemId}
          module={detailsModalTarget.module}
          currentUser={currentUser}
          branchFilter={selectedBranchId}
          initialTab={detailsModalTarget.initialTab || 'purchases'}
          readOnly={detailsModalTarget.readOnly}
          onClose={() => setDetailsModalTarget(null)}
        />
      )}
    </div>
  );
};
