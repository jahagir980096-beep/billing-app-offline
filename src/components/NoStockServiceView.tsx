import React, { useState, useMemo } from 'react';
import {
  Wrench,
  Plus,
  Search,
  Edit3,
  Trash2,
  Power,
  CheckCircle2,
  AlertTriangle,
  ArrowLeft,
  X,
  TrendingUp,
  Tag,
} from 'lucide-react';
import { erpStore } from '../services/erpStore';
import { EmployeeUser, NoStockServiceItem, NoStockTargetCategory, NoStockWorkKind } from '../types/erp';
import { isAdminRole, isSuperAdmin, isReadOnlySupervisor } from '../services/security';
import { autoTranslateText, getMultilingualNames } from '../services/autoTranslate';
import { useLanguage } from '../i18n/LanguageContext';
import { analyzeCatalogDuplicatesAndMatches } from '../utils/catalogDuplicatePreview';
import { CatalogLiveSidePreview } from './CatalogLiveSidePreview';
import { formatNoStockTargetLabel, resolveNoStockTargetCategory } from '../utils/categoryIsolation';

interface NoStockServiceViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
}

export const NoStockServiceView: React.FC<NoStockServiceViewProps> = ({ currentUser, onBack }) => {
  const { t, dir, isRtl } = useLanguage();
  const isAdmin = isAdminRole(currentUser.role);
  const superAdmin = isSuperAdmin(currentUser.role);
  const isReadOnly = isReadOnlySupervisor(currentUser.role);

  const lockedBranchId =
    superAdmin || isAdmin
      ? null
      : erpStore.getLockedBranchIdForUser(currentUser) || erpStore.getDefaultBranchId(currentUser.branchId);
  const canSwitchBranch = superAdmin || isAdmin;

  const [search, setSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState<string>(
    canSwitchBranch ? (erpStore.activeBranchId === 'ALL' ? 'ALL' : erpStore.activeBranchId) : lockedBranchId || erpStore.getDefaultBranchId()
  );
  const [showAllBranches, setShowAllBranches] = useState(canSwitchBranch);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  React.useEffect(() => {
    if (!canSwitchBranch) {
      setShowAllBranches(false);
      setBranchFilter(lockedBranchId || erpStore.getDefaultBranchId());
      return;
    }
    setBranchFilter(erpStore.activeBranchId === 'ALL' ? 'ALL' : erpStore.activeBranchId);
  }, [erpStore.activeBranchId, canSwitchBranch, lockedBranchId]);

  const [serviceName, setServiceName] = useState('');
  const [localName, setLocalName] = useState('');
  const [serviceCode, setServiceCode] = useState('');
  const [codeManuallyEdited, setCodeManuallyEdited] = useState(false);
  const [localManuallyEdited, setLocalManuallyEdited] = useState(false);
  const [sellingPrice, setSellingPrice] = useState('');
  const [description, setDescription] = useState('');
  const [branchId, setBranchId] = useState<string>(
    canSwitchBranch ? (erpStore.activeBranchId === 'ALL' ? 'ALL' : erpStore.activeBranchId) : lockedBranchId || erpStore.getDefaultBranchId()
  );
  const [isActive, setIsActive] = useState(true);
  const [noStockWorkKind, setNoStockWorkKind] = useState<NoStockWorkKind>('no_stock_item');
  const [noStockTargetCategory, setNoStockTargetCategory] = useState<NoStockTargetCategory>('normal');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const effectiveModalBranchId = canSwitchBranch
    ? branchId
    : lockedBranchId || erpStore.getDefaultBranchId();

  const modalDuplicateAnalysis = useMemo(
    () =>
      analyzeCatalogDuplicatesAndMatches({
        branchId: effectiveModalBranchId,
        categoryType: 'no_stock_service',
        nameEn: serviceName,
        excludeIds: editingId ? [editingId] : undefined,
      }),
    [
      effectiveModalBranchId,
      serviceName,
      editingId,
      erpStore.noStockServices,
      erpStore.accessories,
      erpStore.storeVersion,
    ]
  );

  const effectiveModalBranchName =
    effectiveModalBranchId === 'ALL'
      ? t('All Branches')
      : erpStore.getBranchName(effectiveModalBranchId);

  const secLang = erpStore.settings.secondaryPrintLang || 'ar';
  const report = useMemo(
    () => erpStore.getNoStockServiceSalesReport(erpStore.activeBranchId),
    [erpStore.sales, erpStore.activeBranchId, erpStore.branches, erpStore.storeVersion]
  );
  const reportBreakdown = useMemo(() => {
    const map = new Map<string, { serviceName: string; count: number; revenue: number }>();
    report.rows.forEach((r) => {
      const cur = map.get(r.serviceName) || { serviceName: r.serviceName, count: 0, revenue: 0 };
      cur.count += r.quantity;
      cur.revenue += r.total;
      map.set(r.serviceName, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [report.rows]);

  const services = useMemo(() => {
    const q = search.trim().toLowerCase();
    return erpStore.noStockServices
      .filter((s) => !s.isDeleted)
      .filter((s) => {
        if ((superAdmin || isAdmin) && (showAllBranches || branchFilter === 'ALL')) return true;
        const effectiveBr = branchFilter === 'ALL' ? erpStore.activeBranchId : branchFilter;
        return !s.branchId || s.branchId === 'ALL' || erpStore.isSameBranch(s.branchId, effectiveBr);
      })
      .filter((s) => {
        if (!q) return true;
        return (
          s.serviceName.toLowerCase().includes(q) ||
          s.serviceCode.toLowerCase().includes(q) ||
          (s.localName || '').toLowerCase().includes(q) ||
          (s.description || '').toLowerCase().includes(q)
        );
      });
  }, [search, branchFilter, showAllBranches, superAdmin, isAdmin, erpStore.noStockServices, erpStore.activeBranchId, erpStore.branches, erpStore.storeVersion]);

  const handleNameChange = (val: string) => {
    setServiceName(val);
    if (!codeManuallyEdited) {
      setServiceCode(val.trim() ? erpStore.generateCleanItemCodeFromName(val, editingId || undefined) : '');
    }
    if (!localManuallyEdited && secLang !== 'none') {
      const m = getMultilingualNames(val);
      setLocalName(val.trim() ? m[secLang] || autoTranslateText(val, secLang) : '');
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setServiceName('');
    setLocalName('');
    setServiceCode('');
    setCodeManuallyEdited(false);
    setLocalManuallyEdited(false);
    setSellingPrice('');
    setDescription('');
    setBranchId(
      canSwitchBranch
        ? erpStore.activeBranchId === 'ALL'
          ? 'ALL'
          : erpStore.activeBranchId
        : lockedBranchId || erpStore.getDefaultBranchId()
    );
    setIsActive(true);
    setNoStockWorkKind('no_stock_item');
    setNoStockTargetCategory('normal');
  };

  const openCreate = () => {
    resetForm();
    setFormOpen(true);
    setFeedback(null);
    setModalError(null);
  };

  const openEdit = (item: NoStockServiceItem) => {
    setEditingId(item.id);
    setServiceName(item.serviceName);
    setLocalName(item.localName || '');
    setServiceCode(item.serviceCode);
    setCodeManuallyEdited(true);
    setLocalManuallyEdited(Boolean(item.localName));
    setSellingPrice(String(item.sellingPrice));
    setDescription(item.description || '');
    setBranchId(item.branchId || 'ALL');
    setIsActive(item.isActive);
    const resolvedTarget = resolveNoStockTargetCategory({
      noStockTargetCategory: item.noStockTargetCategory,
      noStockWorkKind: item.noStockWorkKind,
      recordCategory: item.category,
    });
    setNoStockTargetCategory(resolvedTarget);
    setNoStockWorkKind(item.noStockWorkKind || (resolvedTarget === 'repairing' ? 'service_work' : 'no_stock_item'));
    setFormOpen(true);
    setFeedback(null);
    setModalError(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setModalError(null);
    const cleanedName = serviceName.trim().replace(/\s+/g, ' ');
    if (!cleanedName) {
      setModalError('Service Name is required.');
      return;
    }
    if (modalDuplicateAnalysis.exactMatch) {
      const msg = `Already entered: "${modalDuplicateAnalysis.exactMatch.nameEn}" already exists in ${effectiveModalBranchName}.`;
      setModalError(msg);
      return;
    }
    const price = Number(sellingPrice);
    if (isNaN(price) || price < 0) {
      setModalError('Enter a valid non-negative Selling Price.');
      return;
    }
    setSaving(true);
    try {
      const saved = await erpStore.saveNoStockService(
        {
          id: editingId || undefined,
          branchId: effectiveModalBranchId,
          serviceName: cleanedName,
          localName: localName.trim() || undefined,
          serviceCode: serviceCode.trim() || undefined,
          sellingPrice: price,
          description: description.trim() || undefined,
          isActive,
          noStockWorkKind,
          noStockTargetCategory,
        },
        currentUser.name,
        currentUser.role
      );
      setFormOpen(false);
      resetForm();
      setFeedback({
        type: 'ok',
        text: `No-Stock Service "${saved.serviceName}" (${saved.serviceCode}) saved and ready for POS billing.`,
      });
    } catch (err: any) {
      const msg = err?.message || 'Failed to save service.';
      setModalError(msg);
      setFeedback({ type: 'err', text: msg });
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (item: NoStockServiceItem) => {
    try {
      await erpStore.toggleNoStockServiceStatus(item.id, !item.isActive, currentUser.name, currentUser.role);
      setFeedback({
        type: 'ok',
        text: `${item.serviceName} is now ${!item.isActive ? 'ACTIVE' : 'INACTIVE'}.`,
      });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Status update failed.' });
    }
  };

  const handleDelete = async (item: NoStockServiceItem) => {
    try {
      await erpStore.softDeleteNoStockService(item.id, currentUser.name, currentUser.role);
      setFeedback({ type: 'ok', text: `Service "${item.serviceName}" deleted.` });
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Delete failed.' });
    }
  };

  return (
    <div dir={dir} className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-3 bg-white dark:bg-slate-900 rounded-lg border border-slate-300 dark:border-slate-700 shadow-sm">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-medium border border-slate-300 dark:border-slate-700"
              >
                <ArrowLeft className={`w-3.5 h-3.5 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
              </button>
            )}
            <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Wrench className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              {t('No Stock Service Management')}
            </h2>
          </div>
        </div>

        {!isReadOnly && (
          <button
            type="button"
            onClick={openCreate}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            {t('Add No-Stock Service')}
          </button>
        )}
      </div>

      {/* Compact KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="px-3 py-2 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 flex items-center justify-between gap-2 min-w-0">
          <span className="text-[10.5px] uppercase text-slate-500 dark:text-slate-400 truncate">{t('Active Services')}</span>
          <span className="text-base font-bold font-mono tabular-nums text-indigo-600 dark:text-indigo-400" dir="ltr">
            {erpStore.noStockServices.filter((s) => !s.isDeleted && s.isActive).length}
          </span>
        </div>
        <div className="px-3 py-2 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 flex items-center justify-between gap-2 min-w-0">
          <span className="text-[10.5px] uppercase text-slate-500 dark:text-slate-400 truncate">{t('Inactive Services')}</span>
          <span className="text-base font-bold font-mono tabular-nums text-slate-700 dark:text-slate-300" dir="ltr">
            {erpStore.noStockServices.filter((s) => !s.isDeleted && !s.isActive).length}
          </span>
        </div>
        <div className="px-3 py-2 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 flex items-center justify-between gap-2 min-w-0">
          <span className="text-[10.5px] uppercase text-slate-500 dark:text-slate-400 truncate">{t('Service Qty Billed')}</span>
          <span className="text-base font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400" dir="ltr">
            {report.totalCount}
          </span>
        </div>
        <div className="px-3 py-2 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 flex items-center justify-between gap-2 min-w-0">
          <span className="text-[10.5px] uppercase text-slate-500 dark:text-slate-400 truncate">{t('No-Stock Service Revenue')}</span>
          <span className="text-base font-bold font-mono tabular-nums text-cyan-600 dark:text-cyan-400" dir="ltr">
            {erpStore.formatMoney(report.totalRevenue)}
          </span>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-3 py-2 rounded border text-[11px] font-medium flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-400 text-rose-800 dark:text-rose-200'
          }`}
        >
          <span className="flex items-center gap-1.5">
            {feedback.type === 'ok' ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Compact Search & Filter */}
      <div className="flex flex-wrap items-center gap-2 p-2.5 bg-white dark:bg-slate-900 rounded-lg border border-slate-300 dark:border-slate-700">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute start-2.5 top-2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search service name, local name, code...')}
            className="w-full ps-8 pe-2.5 py-1.5 text-base md:text-xs rounded bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
          />
        </div>
        {canSwitchBranch && (
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showAllBranches}
              onChange={(e) => setShowAllBranches(e.target.checked)}
              className="rounded border-slate-300"
            />
            {t('Show All Branches')}
          </label>
        )}
        {canSwitchBranch && !showAllBranches && (
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="px-2.5 py-1.5 text-base md:text-xs rounded bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-medium"
          >
            <option value="ALL">{t('All Branches')}</option>
            {erpStore.branches.filter((b) => !b.isDeleted).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.branchCode})
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Compact Box-Grid Registered Services Table (12-15 Rows Visible) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 overflow-auto max-h-[calc(100vh-260px)] min-h-[320px]">
        <table className="w-full border-collapse text-start text-[11px] leading-tight">
          <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
            <tr>
              <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1.5 w-8 text-center">#</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Service Code')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5">{t('Service Name & Local Name')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 whitespace-nowrap">{t('Scope / Branch')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-end whitespace-nowrap">{t('Selling Price')}</th>
              <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center whitespace-nowrap">{t('Status')}</th>
              {!isReadOnly && <th className="border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-center w-24">{t('Actions')}</th>}
            </tr>
          </thead>
          <tbody>
            {services.length === 0 ? (
              <tr>
                <td colSpan={7} className="border border-slate-300 dark:border-slate-700 px-4 py-8 text-center text-slate-500">
                  {t('No no-stock service items found.')}
                </td>
              </tr>
            ) : (
              services.map((srv, idx) => (
                <tr
                  key={srv.id}
                  tabIndex={0}
                  data-erp-nav-row="true"
                  className="odd:bg-white even:bg-slate-50/50 dark:odd:bg-slate-900 dark:even:bg-slate-900/60 hover:bg-cyan-50/70 dark:hover:bg-slate-800/70"
                >
                  <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1 font-mono text-center text-slate-500">
                    {idx + 1}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 font-mono font-semibold text-indigo-700 dark:text-indigo-300 whitespace-nowrap" dir="ltr">
                    {srv.serviceCode}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 max-w-[320px]">
                    <div className="flex items-baseline gap-2 truncate">
                      <span className="font-medium text-slate-900 dark:text-white truncate">{srv.serviceName}</span>
                      <span className="shrink-0 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-[9.5px] font-bold">
                        {formatNoStockTargetLabel(
                          resolveNoStockTargetCategory({
                            noStockTargetCategory: srv.noStockTargetCategory,
                            noStockWorkKind: srv.noStockWorkKind,
                            recordCategory: srv.category,
                          }),
                          srv.noStockWorkKind
                        )}
                      </span>
                      {srv.localName && (
                        <span className="text-[10.5px] text-slate-500 dark:text-slate-400 shrink-0" dir={secLang === 'ar' ? 'rtl' : 'ltr'}>
                          {srv.localName}
                        </span>
                      )}
                      {srv.description && (
                        <span className="text-[10px] text-slate-400 truncate hidden sm:inline">· {srv.description}</span>
                      )}
                    </div>
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {!srv.branchId || srv.branchId === 'ALL'
                      ? t('All Branches')
                      : erpStore.getBranchName(srv.branchId)}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 text-end font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap" dir="ltr">
                    {erpStore.formatMoney(srv.sellingPrice)}
                  </td>
                  <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 text-center whitespace-nowrap">
                    <span
                      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        srv.isActive
                          ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {srv.isActive ? t('ACTIVE') : t('INACTIVE')}
                    </span>
                  </td>
                  {!isReadOnly && (
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-0.5">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(srv)}
                          title={t('Edit Service')}
                          className="p-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-indigo-600 dark:text-indigo-400"
                        >
                          <Edit3 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggle(srv)}
                          title={srv.isActive ? t('Deactivate') : t('Activate')}
                          className="p-1 rounded bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-amber-600 dark:text-amber-400"
                        >
                          <Power className="w-3 h-3" />
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => handleDelete(srv)}
                            title={t('Delete Service')}
                            className="p-1 rounded bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-600 dark:text-rose-400"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Compact Box-Grid No-Stock Service Sales Summary */}
      {reportBreakdown.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 overflow-hidden">
          <div className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 border-b border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
            {t('No-Stock Service Sales Summary')}
          </div>
          <div className="overflow-auto max-h-60">
            <table className="w-full border-collapse text-start text-[11px] leading-tight">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <th className="border border-slate-300 dark:border-slate-700 px-1.5 py-1 w-8 text-center">#</th>
                  <th className="border border-slate-300 dark:border-slate-700 px-2 py-1">{t('Service Name')}</th>
                  <th className="border border-slate-300 dark:border-slate-700 px-2 py-1 text-end">{t('Qty Billed')}</th>
                  <th className="border border-slate-300 dark:border-slate-700 px-2 py-1 text-end">{t('Revenue')}</th>
                </tr>
              </thead>
              <tbody>
                {reportBreakdown.map((b, idx) => (
                  <tr
                    key={b.serviceName}
                    tabIndex={0}
                    data-erp-nav-row="true"
                    className="odd:bg-white even:bg-slate-50/50 dark:odd:bg-slate-900 dark:even:bg-slate-900/60 hover:bg-cyan-50/70 dark:hover:bg-slate-800/70"
                  >
                    <td className="border border-slate-300 dark:border-slate-700 px-1.5 py-1 font-mono text-center text-slate-500">{idx + 1}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 font-medium text-slate-900 dark:text-white">{b.serviceName}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 text-end font-mono tabular-nums" dir="ltr">{b.count}</td>
                    <td className="border border-slate-300 dark:border-slate-700 px-2 py-1 text-end font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400" dir="ltr">
                      {erpStore.formatMoney(b.revenue)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {formOpen && (
        <div dir={dir} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 overflow-y-auto">
          <div className="w-full max-w-4xl my-auto flex flex-col lg:flex-row gap-3 items-start">
            <form
              onSubmit={handleSave}
              className="add-category-compact flex-1 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-4 space-y-3 text-xs shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-2.5">
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Tag className="w-4 h-4 text-indigo-600" />
                  {editingId ? t('Edit No-Stock Service') : t('Create No-Stock Service')}
                </h3>
                <button type="button" onClick={() => setFormOpen(false)} className="text-slate-400 hover:text-slate-900">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {(modalDuplicateAnalysis.exactMatch || modalError) && (
                <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-400 text-rose-800 dark:text-rose-200 text-[11px] font-bold flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <span>
                    {modalError ||
                      `${t('Already entered')}: "${modalDuplicateAnalysis.exactMatch?.nameEn}" ${t('already exists in this branch & department.')}`}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-2.5 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('No Stock Type *')}
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setNoStockWorkKind('no_stock_item');
                        if (noStockTargetCategory === 'repairing') setNoStockTargetCategory('normal');
                      }}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                        noStockWorkKind === 'no_stock_item'
                          ? 'bg-blue-700 border-blue-700 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {t('Normal')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNoStockWorkKind('service_work');
                        setNoStockTargetCategory('repairing');
                      }}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                        noStockWorkKind === 'service_work'
                          ? 'bg-violet-700 border-violet-700 text-white'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {t('Service')}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Target Category / Department *')}
                  </label>
                  <select
                    value={noStockTargetCategory}
                    onChange={(e) => {
                      const nextTarget = e.target.value as NoStockTargetCategory;
                      setNoStockTargetCategory(nextTarget);
                      setNoStockWorkKind(nextTarget === 'repairing' ? 'service_work' : 'no_stock_item');
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 text-slate-900 dark:text-white font-bold text-xs"
                  >
                    <option value="normal">{t('Normal (Mobile + Watch + General Accessories)')}</option>
                    <option value="repairing">{t('Service (Mobile Repairing)')}</option>
                    <option value="mobile">{t('Mobile Category Only')}</option>
                    <option value="watch">{t('Watch Category Only')}</option>
                    <option value="general_accessories">{t('General Accessories Only')}</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {noStockTargetCategory === 'repairing' ? t('Service Name (English) *') : t('No Stock Item Name (English) *')}
                </label>
                <input
                  type="text"
                  required
                  value={serviceName}
                  onChange={(e) => {
                    setModalError(null);
                    handleNameChange(e.target.value);
                  }}
                  placeholder={t('e.g. Mobile Software Flashing')}
                  className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold text-base md:text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Local Name (Auto-Generated)')}
                  </label>
                  <input
                    type="text"
                    dir={secLang === 'ar' ? 'rtl' : 'ltr'}
                    value={localName}
                    onChange={(e) => {
                      setLocalName(e.target.value);
                      setLocalManuallyEdited(true);
                    }}
                    placeholder={t('Auto-translated')}
                    className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-base md:text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Service Code *')} {!superAdmin && <span className="text-[10px] font-normal text-slate-500">({t('Auto')})</span>}
                  </label>
                  <input
                    type="text"
                    required
                    readOnly={!superAdmin && Boolean(editingId)}
                    value={serviceCode}
                    onChange={(e) => {
                      setServiceCode(e.target.value.toUpperCase());
                      setCodeManuallyEdited(true);
                    }}
                    placeholder={t('AUTO-GENERATED')}
                    dir="ltr"
                    className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-mono font-bold text-indigo-700 dark:text-indigo-300 text-base md:text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('Selling Price (QAR) *')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    placeholder="0.00"
                    dir="ltr"
                    className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 font-mono font-bold text-emerald-700 dark:text-emerald-400 text-base md:text-xs"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Branch Availability')}</label>
                  <select
                    value={canSwitchBranch ? branchId : lockedBranchId || erpStore.getDefaultBranchId()}
                    disabled={!canSwitchBranch}
                    onChange={(e) => {
                      if (!canSwitchBranch) return;
                      setModalError(null);
                      setBranchId(e.target.value);
                    }}
                    className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold text-base md:text-xs disabled:opacity-85"
                  >
                    {canSwitchBranch && <option value="ALL">{t('All Branches')}</option>}
                    {(canSwitchBranch ? erpStore.branches.filter((b) => !b.isDeleted) : erpStore.getAuthorizedBranches(currentUser)).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.branchCode})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">{t('Description / Notes')}</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t('Optional service terms or details...')}
                  className="w-full px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-base md:text-xs"
                />
              </div>

              <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                {t('Service is Active (Available in POS Billing)')}
              </label>

              <div className="flex justify-end gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving || Boolean(modalDuplicateAnalysis.exactMatch)}
                  className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black disabled:opacity-50"
                >
                  {saving ? t('Saving...') : modalDuplicateAnalysis.exactMatch ? t('Already entered') : t('Save Service')}
                </button>
              </div>
            </form>

            <CatalogLiveSidePreview
              analysis={modalDuplicateAnalysis}
              branchName={effectiveModalBranchName}
              categoryType="no_stock_service"
              isEditMode={Boolean(editingId)}
            />
          </div>
        </div>
      )}
    </div>
  );
};
