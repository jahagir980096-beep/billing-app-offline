import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Edit3,
  Plus,
  Power,
  Radio,
  Save,
  ShieldCheck,
  X,
} from 'lucide-react';
import { EmployeeUser } from '../types/erp';
import {
  RechargeRegisterLineConfig,
  RechargeRegisterParentOperator,
} from '../types/recharge';
import { erpStore } from '../services/erpStore';
import { isAdminRole } from '../services/security';
import {
  getDefaultRegisterLines,
  saveRechargeRegisterLine,
  subscribeRechargeRegisterLines,
  toggleRechargeRegisterLineActive,
} from '../services/rechargeService';

interface AdminRechargeLinesPanelProps {
  currentUser: EmployeeUser;
  initialBranchId?: string;
  lockBranchSelection?: boolean;
  compact?: boolean;
}

const PARENT_OPTIONS: {
  value: RechargeRegisterParentOperator;
  label: string;
  badgeClass: string;
  hint: string;
}[] = [
  {
    value: 'vodafone',
    label: 'Vodafone (Extra Line)',
    badgeClass: 'bg-[#B91C1C] text-white',
    hint: 'Placed beside Vodafone columns in horizontal register',
  },
  {
    value: 'ooredoo',
    label: 'Ooredoo (Extra Line)',
    badgeClass: 'bg-[#D91B24] text-white',
    hint: 'Placed beside Ooredoo columns in horizontal register',
  },
  {
    value: 'paythem',
    label: 'Paythem (Extra Line)',
    badgeClass: 'bg-[#0052CC] text-white',
    hint: 'Placed beside Paythem columns in horizontal register',
  },
  {
    value: 'custom',
    label: 'Other / Custom Operator',
    badgeClass: 'bg-[#0F766E] text-white',
    hint: 'Added as a new horizontal operator section after Paythem',
  },
];

function getParentBadgeClass(parent: RechargeRegisterParentOperator): string {
  if (parent === 'ooredoo') return 'bg-[#D91B24] text-white';
  if (parent === 'vodafone') return 'bg-[#B91C1C] text-white';
  if (parent === 'paythem') return 'bg-[#0052CC] text-white';
  return 'bg-[#0F766E] text-white';
}

export const AdminRechargeLinesPanel: React.FC<AdminRechargeLinesPanelProps> = ({
  currentUser,
  initialBranchId,
  lockBranchSelection = false,
  compact = false,
}) => {
  const isAdmin = isAdminRole(currentUser.role);

  const activeBranches = useMemo(
    () => erpStore.branches.filter((b) => !b.isDeleted && b.isActive !== false),
    [erpStore.branches.length, erpStore.storeVersion]
  );

  const defaultBranchId = useMemo(() => {
    if (initialBranchId && initialBranchId !== 'ALL') return initialBranchId;
    if (erpStore.activeBranchId && erpStore.activeBranchId !== 'ALL') return erpStore.activeBranchId;
    return activeBranches[0]?.id || '';
  }, [initialBranchId, activeBranches]);

  const [selectedBranchId, setSelectedBranchId] = useState<string>(defaultBranchId);
  const [customLines, setCustomLines] = useState<RechargeRegisterLineConfig[]>([]);
  const [syncError, setSyncError] = useState<string | null>(null);

  // Add / Edit form state
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [parentOperator, setParentOperator] = useState<RechargeRegisterParentOperator>('vodafone');
  const [label, setLabel] = useState('');
  const [shortCode, setShortCode] = useState('');
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (initialBranchId && initialBranchId !== 'ALL' && lockBranchSelection) {
      setSelectedBranchId(initialBranchId);
      return;
    }
    if ((!selectedBranchId || selectedBranchId === 'ALL') && defaultBranchId) {
      setSelectedBranchId(defaultBranchId);
    }
  }, [initialBranchId, lockBranchSelection, selectedBranchId, defaultBranchId]);

  useEffect(() => {
    if (!selectedBranchId || selectedBranchId === 'ALL') {
      setCustomLines([]);
      return;
    }
    setSyncError(null);
    return subscribeRechargeRegisterLines(selectedBranchId, setCustomLines, setSyncError);
  }, [selectedBranchId]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 5000);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const defaultLines = useMemo(
    () => (selectedBranchId ? getDefaultRegisterLines(selectedBranchId) : []),
    [selectedBranchId]
  );

  const selectedBranch = useMemo(
    () => activeBranches.find((b) => erpStore.isSameBranch(b.id, selectedBranchId)) || null,
    [activeBranches, selectedBranchId]
  );

  const resetForm = () => {
    setEditingLineId(null);
    setLabel('');
    setShortCode('');
  };

  const handleStartEdit = (line: RechargeRegisterLineConfig) => {
    setEditingLineId(line.id);
    setParentOperator(line.parentOperator);
    setLabel(line.label);
    setShortCode(line.shortCode);
    setFeedback(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!selectedBranchId || selectedBranchId === 'ALL') {
      setFeedback({ type: 'error', message: 'Please select a branch first.' });
      return;
    }
    if (!label.trim()) {
      setFeedback({ type: 'error', message: 'Please enter a line name (for example: Vodafone 2).' });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const saved = await saveRechargeRegisterLine({
        branchId: selectedBranchId,
        lineId: editingLineId || undefined,
        parentOperator,
        label: label.trim(),
        shortCode: shortCode.trim() || undefined,
        existingLines: [...defaultLines, ...customLines],
        actor: currentUser,
      });
      setFeedback({
        type: 'success',
        message: editingLineId
          ? `Updated "${saved.label}" (${saved.shortCode}) for ${selectedBranch?.name || selectedBranchId}.`
          : `Added "${saved.label}" (${saved.shortCode}) to ${selectedBranch?.name || selectedBranchId} Recharge Register.`,
      });
      resetForm();
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to save recharge line.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleToggleLine = async (line: RechargeRegisterLineConfig) => {
    if (!isAdmin || togglingId) return;
    setTogglingId(line.id);
    setFeedback(null);
    try {
      await toggleRechargeRegisterLineActive({
        lineId: line.id,
        isActive: !line.isActive,
        actor: currentUser,
      });
      setFeedback({
        type: 'success',
        message: `${!line.isActive ? 'Activated' : 'Deactivated'} "${line.label}". Historical saved entries remain preserved.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update line status.',
      });
    } finally {
      setTogglingId(null);
    }
  };

  if (!isAdmin) {
    return (
      <div className="p-6 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center gap-2.5">
        <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
        <div>
          <div className="font-black">Admin Permission Required</div>
          <div className="mt-0.5">
            Only Admin / Super Admin can add or configure dynamic Recharge Register operator lines per branch.
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={compact ? 'space-y-4' : 'space-y-5'}>
      {/* Header & Branch Picker */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0E3F96] text-white flex items-center justify-center shrink-0">
            <Radio className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              Dynamic Recharge Register Operator Lines
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Add extra recharge lines under Vodafone, Ooredoo, Paythem, or custom operators per branch (strictly branch-isolated, QAR).
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-slate-500 shrink-0" />
          {lockBranchSelection ? (
            <span className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-extrabold text-slate-900 dark:text-white">
              {selectedBranch?.name || selectedBranchId}
            </span>
          ) : (
            <select
              value={selectedBranchId}
              onChange={(e) => {
                setSelectedBranchId(e.target.value);
                resetForm();
              }}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0E3F96]"
              aria-label="Select Branch for Recharge Lines"
            >
              {activeBranches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} {b.branchCode ? `(${b.branchCode})` : ''}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Feedback / Error Banner */}
      {(feedback || syncError) && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${
            syncError || feedback?.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {syncError || feedback?.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            )}
            <span>{syncError || feedback?.message}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setFeedback(null);
              setSyncError(null);
            }}
            className="p-0.5 rounded hover:bg-black/5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Add / Edit Extra Line Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#0E3F96]" />
            {editingLineId ? 'Edit Extra Recharge Line' : 'Add New Operator / Sub-Line'}
          </div>
          {editingLineId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-[11px] font-bold text-slate-500 hover:text-slate-800"
            >
              Cancel Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
              Parent Operator Group *
            </label>
            <select
              value={parentOperator}
              onChange={(e) => setParentOperator(e.target.value as RechargeRegisterParentOperator)}
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0E3F96]"
            >
              {PARENT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-5">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
              Line Display Name *
            </label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={60}
              placeholder={
                parentOperator === 'vodafone'
                  ? 'e.g. Vodafone 2 or Vodafone Postpaid'
                  : parentOperator === 'ooredoo'
                  ? 'e.g. Ooredoo Sim 2'
                  : parentOperator === 'paythem'
                  ? 'e.g. Paythem Counter 2'
                  : 'e.g. International Topup'
              }
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0E3F96]"
            />
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
              Short Code (Optional)
            </label>
            <input
              type="text"
              value={shortCode}
              onChange={(e) => setShortCode(e.target.value.toUpperCase())}
              maxLength={6}
              placeholder={parentOperator === 'vodafone' ? 'VF2' : parentOperator === 'ooredoo' ? 'OO2' : 'PT2'}
              className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold text-slate-900 dark:text-white uppercase focus:outline-none focus:ring-2 focus:ring-[#0E3F96]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              Appears immediately as a horizontal column group (Machine | Cash | Profit | Final) for{' '}
              <strong>{selectedBranch?.name || selectedBranchId}</strong>.
            </span>
          </div>
          <button
            type="submit"
            disabled={saving || !selectedBranchId}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E3F96] hover:bg-[#0A2F73] disabled:bg-slate-400 text-white text-xs font-extrabold shadow-sm transition cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : editingLineId ? 'Save Line Changes' : 'Add Recharge Line'}
          </button>
        </div>
      </form>

      {/* Active Lines Table (Default 3 + Admin-Added Extra Lines for Selected Branch) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-100 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-xs font-black text-slate-800 dark:text-slate-200 uppercase tracking-wide">
            Configured Lines for {selectedBranch?.name || selectedBranchId} (
            {defaultLines.length + customLines.filter((l) => l.isActive).length} Active)
          </span>
          <span className="text-[10px] font-bold text-slate-500">Currency: QAR · Strict Branch Isolation</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 text-[11px] font-bold uppercase border-b border-slate-200 dark:border-slate-800">
                <th className="py-2 px-3 text-left">Line Name</th>
                <th className="py-2 px-3 text-left">Group</th>
                <th className="py-2 px-3 text-center">Code</th>
                <th className="py-2 px-3 text-center">Status</th>
                <th className="py-2 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {defaultLines.map((line) => (
                <tr key={line.operatorKey} className="bg-slate-50/40 dark:bg-slate-900/50">
                  <td className="py-2 px-3 font-extrabold text-slate-900 dark:text-white">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black ${getParentBadgeClass(line.parentOperator)}`}>
                        {line.label}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">Built-in Core Line</span>
                    </div>
                  </td>
                  <td className="py-2 px-3 uppercase font-bold text-slate-600 dark:text-slate-300 text-[11px]">
                    {line.parentOperator}
                  </td>
                  <td className="py-2 px-3 text-center font-mono font-bold text-slate-700 dark:text-slate-300">
                    {line.shortCode}
                  </td>
                  <td className="py-2 px-3 text-center">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                      ACTIVE
                    </span>
                  </td>
                  <td className="py-2 px-3 text-right text-[11px] text-slate-400 font-semibold">
                    Always Enabled
                  </td>
                </tr>
              ))}

              {customLines.map((line) => (
                <tr key={line.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2 px-3 font-extrabold text-slate-900 dark:text-white">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black ${getParentBadgeClass(line.parentOperator)}`}>
                        {line.label}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">{line.operatorKey}</span>
                    </div>
                  </td>
                  <td className="py-2 px-3 uppercase font-bold text-slate-600 dark:text-slate-300 text-[11px]">
                    {line.parentOperator}
                  </td>
                  <td className="py-2 px-3 text-center font-mono font-bold text-slate-700 dark:text-slate-300">
                    {line.shortCode}
                  </td>
                  <td className="py-2 px-3 text-center">
                    {line.isActive ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                        ACTIVE
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 text-[10px] font-black">
                        INACTIVE
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleStartEdit(line)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={togglingId === line.id}
                        onClick={() => void handleToggleLine(line)}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                          line.isActive
                            ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                            : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200'
                        }`}
                      >
                        <Power className="w-3 h-3" />
                        {togglingId === line.id ? '...' : line.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}

              {customLines.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-4 px-3 text-center text-[11px] text-slate-500">
                    No extra dynamic lines added yet for <strong>{selectedBranch?.name || selectedBranchId}</strong>. Use the form above to add extra lines (e.g., Vodafone 2, Ooredoo Sim 2, or another operator).
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
