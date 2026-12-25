import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  MapPin,
  Phone,
  Plus,
  Search,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { erpStore } from '../../services/erpStore';
import { EmployeeUser, Party, PaymentMethod } from '../../types/erp';
import { useLanguage } from '../../i18n/LanguageContext';
import { isReadOnlySupervisor } from '../../services/security';
import { roundMoney } from '../../utils/moneyMath';

export interface MobilePartiesViewProps {
  currentUser: EmployeeUser;
  initialMode?: 'customer' | 'supplier';
}

export const MobilePartiesView: React.FC<MobilePartiesViewProps> = ({
  currentUser,
  initialMode = 'customer',
}) => {
  const { t } = useLanguage();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const currency = erpStore.settings.currency || 'QAR';
  const activeBranchId =
    erpStore.activeBranchId === 'ALL'
      ? erpStore.getDefaultBranchId(currentUser.branchId)
      : erpStore.activeBranchId;

  const [mode, setMode] = useState<'customer' | 'supplier'>(initialMode);
  const [query, setQuery] = useState('');
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'due' | 'settled'>('all');
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [selectedParty, setSelectedParty] = useState<Party | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  useEffect(() => erpStore.subscribe(() => setRefreshTick((n) => n + 1)), []);

  // Add party form
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [formError, setFormError] = useState<string | null>(null);

  // Payment entry form inside party detail sheet
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [payMsg, setPayMsg] = useState<string | null>(null);

  const parties = useMemo(() => {
    const base =
      mode === 'supplier'
        ? erpStore.getBranchSuppliers(erpStore.activeBranchId)
        : erpStore.getBranchCustomers(erpStore.activeBranchId);
    const q = query.trim().toLowerCase();
    return base
      .filter((p) => !p.isDeleted)
      .filter((p) => {
        const bal =
          mode === 'supplier'
            ? erpStore.getBranchPartyBalance(p.id, erpStore.activeBranchId)
            : Number(p.currentBalance || 0);
        if (balanceFilter === 'due' && Math.abs(bal) < 0.01) return false;
        if (balanceFilter === 'settled' && Math.abs(bal) >= 0.01) return false;
        if (!q) return true;
        return (
          (p.name || '').toLowerCase().includes(q) ||
          (p.phone || '').toLowerCase().includes(q) ||
          (p.address || '').toLowerCase().includes(q)
        );
      });
  }, [balanceFilter, mode, query, refreshTick]);

  const handleAddParty = (e: React.FormEvent) => {
    e.preventDefault();
    if (isReadOnly) return;
    if (!name.trim()) {
      setFormError(t('Please enter name.'));
      return;
    }
    const openBal = roundMoney(Number(openingBalance || 0));
    const signedBal = mode === 'supplier' ? -Math.abs(openBal) : Math.abs(openBal);
    const party: Party = {
      id: `party-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      branchId: activeBranchId,
      name: name.trim(),
      phone: phone.trim() || '—',
      address: address.trim() || undefined,
      type: mode,
      category: 'general',
      openingBalance: signedBal,
      currentBalance: signedBal,
      createdAt: new Date().toISOString(),
    };
    erpStore.parties.unshift(party);
    erpStore.persistDoc('parties', party.id, party);
    erpStore.addAuditLog(
      'CREATE_PARTY',
      'parties',
      party.id,
      `Added ${party.type}: ${party.name} (${party.phone})`,
      currentUser.name,
      currentUser.role,
      activeBranchId
    );
    erpStore.notify();
    setName('');
    setPhone('');
    setAddress('');
    setOpeningBalance('0');
    setFormError(null);
    setIsAddOpen(false);
    setRefreshTick((v) => v + 1);
  };

  const handlePostPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParty || isReadOnly) return;
    const amt = roundMoney(Number(payAmount || 0));
    if (amt <= 0) {
      setPayMsg(t('Enter a valid amount greater than 0.'));
      return;
    }
    try {
      erpStore.recordPartyPayment(
        selectedParty.id,
        amt,
        mode === 'supplier' ? 'paid_to_supplier' : 'received_from_customer',
        payMethod,
        payRef.trim() || `MOB-${Date.now().toString().slice(-5)}`,
        payNotes.trim() || `${mode === 'supplier' ? 'Supplier payment' : 'Customer receipt'} (Mobile)`,
        currentUser.name,
        currentUser.role
      );
      setPayAmount('');
      setPayRef('');
      setPayNotes('');
      setPayMsg(`${t('Payment Saved')}: ${currency} ${amt.toFixed(2)}`);
      const updated = erpStore.parties.find((p) => p.id === selectedParty.id) || selectedParty;
      setSelectedParty({ ...updated });
      setRefreshTick((v) => v + 1);
    } catch (err: any) {
      setPayMsg(err?.message || t('Unable to record payment.'));
    }
  };

  const selectedPartyTx = useMemo(() => {
    if (!selectedParty) return [];
    return erpStore
      .filterByBranch(erpStore.partyTransactions, erpStore.activeBranchId)
      .filter((tx) => tx.partyId === selectedParty.id)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
      .slice(0, 25);
  }, [selectedParty, refreshTick]);

  return (
    <div className="erp-m-page-enter px-3 pt-3 pb-6 space-y-3" data-erp-mobile-parties="true">
      {/* Customers / Suppliers Segmented Tabs */}
      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80">
        <button
          type="button"
          onClick={() => setMode('customer')}
          className={`min-h-[40px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 erp-m-tap ${
            mode === 'customer' ? 'bg-[#7D1747] text-white shadow-sm' : 'text-slate-700 dark:text-slate-300'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          {t('Customers')}
        </button>
        <button
          type="button"
          onClick={() => setMode('supplier')}
          className={`min-h-[40px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 erp-m-tap ${
            mode === 'supplier' ? 'bg-[#7D1747] text-white shadow-sm' : 'text-slate-700 dark:text-slate-300'
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          {t('Suppliers')}
        </button>
      </div>

      {/* Search + Add Button */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={mode === 'supplier' ? t('Search suppliers...') : t('Search customers...')}
            className="erp-m-input pl-10 pr-3"
          />
        </div>
        {!isReadOnly && (
          <button
            type="button"
            onClick={() => {
              setFormError(null);
              setIsAddOpen(true);
            }}
            aria-label={mode === 'supplier' ? t('Add Supplier') : t('Add Customer')}
            className="shrink-0 min-h-[44px] px-3.5 rounded-2xl bg-[#7D1747] text-white text-xs font-bold flex items-center gap-1 shadow-sm erp-m-tap"
          >
            <Plus className="w-4 h-4" />
            {t('Add')}
          </button>
        )}
      </div>

      {/* Filter Chips */}
      <div className="flex items-center gap-1.5">
        {(
          [
            { id: 'all', label: `${t('All')} (${parties.length})` },
            { id: 'due', label: t('With Balance') },
            { id: 'settled', label: t('Settled') },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setBalanceFilter(f.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold erp-m-tap ${
              balanceFilter === f.id
                ? 'bg-[#7D1747] text-white'
                : 'erp-m-card text-slate-700 dark:text-slate-200'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Party Cards */}
      <div className="space-y-2">
        {parties.length === 0 ? (
          <div className="erp-m-card p-6 text-center text-xs text-slate-500">
            {mode === 'supplier' ? t('No suppliers found.') : t('No customers found.')}
          </div>
        ) : (
          parties.map((p) => {
            const bal =
              mode === 'supplier'
                ? erpStore.getBranchPartyBalance(p.id, erpStore.activeBranchId)
                : Number(p.currentBalance || 0);
            const absBal = Math.abs(bal);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPayMsg(null);
                  setSelectedParty(p);
                }}
                className="erp-m-card erp-m-tap w-full p-3.5 flex items-center justify-between gap-3 text-left"
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                    {p.name}
                  </div>
                  <div className="text-[10.5px] text-slate-500 flex items-center gap-1 mt-0.5 font-mono ltr-keep">
                    <Phone className="w-3 h-3 shrink-0" />
                    <span className="truncate">{p.phone || '—'}</span>
                  </div>
                  {p.address && (
                    <div className="text-[10px] text-slate-400 flex items-center gap-1 truncate mt-0.5">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">{p.address}</span>
                    </div>
                  )}
                </div>
                <div className="text-right shrink-0 font-mono ltr-keep">
                  <div
                    className={`text-xs font-black ${
                      absBal < 0.01
                        ? 'text-emerald-600'
                        : mode === 'supplier'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {currency} {absBal.toFixed(2)}
                  </div>
                  <div className="text-[9.5px] text-slate-400 font-sans">
                    {absBal < 0.01 ? t('Settled') : mode === 'supplier' ? t('Payable') : t('Receivable')}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Add Customer / Supplier Bottom Sheet */}
      {isAddOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="erp-m-sheet-backdrop" onClick={() => setIsAddOpen(false)}>
            <form className="erp-m-sheet" onSubmit={handleAddParty} onClick={(e) => e.stopPropagation()}>
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-[#7D1747]" />
                  {mode === 'supplier' ? t('Add New Supplier') : t('Add New Customer')}
                </h3>
                <button type="button" onClick={() => setIsAddOpen(false)} className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center erp-m-tap">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-3 overflow-y-auto">
                {formError && (
                  <div className="p-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-semibold">{formError}</div>
                )}
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Full Name')} *</label>
                  <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="erp-m-input" />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Phone Number')}</label>
                  <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="erp-m-input font-mono ltr-keep" />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Address')}</label>
                  <input type="text" value={address} onChange={(e) => setAddress(e.target.value)} className="erp-m-input" />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block mb-1">{t('Opening Balance')} ({currency})</label>
                  <input type="number" inputMode="decimal" step="0.01" min="0" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} className="erp-m-input font-mono ltr-keep" />
                </div>
              </div>
              <div className="px-4 pt-2 pb-1 border-t border-slate-200 dark:border-slate-800 flex gap-2">
                <button type="button" onClick={() => setIsAddOpen(false)} className="min-h-[46px] px-4 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-bold erp-m-tap">
                  {t('Cancel')}
                </button>
                <button type="submit" className="flex-1 min-h-[46px] rounded-2xl bg-[#7D1747] text-white text-sm font-black erp-m-tap">
                  {t('Save')}
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Party Details, Payment Entry & Statement Bottom Sheet */}
      {selectedParty &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="erp-m-sheet-backdrop" onClick={() => setSelectedParty(null)}>
            <div className="erp-m-sheet" onClick={(e) => e.stopPropagation()}>
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">{selectedParty.name}</h3>
                  <p className="text-[11px] font-mono text-slate-500 ltr-keep">{selectedParty.phone}</p>
                </div>
                <button type="button" onClick={() => setSelectedParty(null)} className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center erp-m-tap">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4 space-y-3.5 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80">
                    <div className="text-[10px] text-slate-500">{t('Opening Balance')}</div>
                    <div className="text-sm font-black font-mono ltr-keep">
                      {currency} {Math.abs(Number(selectedParty.openingBalance || 0)).toFixed(2)}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80">
                    <div className="text-[10px] text-slate-500">{t('Current Balance')}</div>
                    <div className="text-sm font-black font-mono text-[#7D1747] dark:text-[#E9B7C8] ltr-keep">
                      {currency} {Math.abs(Number(selectedParty.currentBalance || 0)).toFixed(2)}
                    </div>
                  </div>
                </div>

                {!isReadOnly && (
                  <form onSubmit={handlePostPayment} className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2">
                    <div className="font-extrabold text-emerald-800 dark:text-emerald-200">
                      {mode === 'supplier' ? t('Record Supplier Payment') : t('Record Customer Receipt')}
                    </div>
                    {payMsg && <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">{payMsg}</div>}
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0.01"
                        placeholder={`${t('Amount')} (${currency})`}
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="erp-m-input font-mono ltr-keep"
                      />
                      <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)} className="erp-m-input">
                        <option value="cash">{t('Cash')}</option>
                        <option value="card">{t('Card')}</option>
                        <option value="bank_transfer">{t('Bank')}</option>
                      </select>
                    </div>
                    <input
                      type="text"
                      placeholder={t('Reference / Notes (Optional)')}
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                      className="erp-m-input"
                    />
                    <button
                      type="submit"
                      className="w-full min-h-[44px] rounded-2xl bg-emerald-600 text-white font-black flex items-center justify-center gap-1.5 erp-m-tap"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {t('Post Payment')}
                    </button>
                  </form>
                )}

                <div>
                  <h4 className="font-extrabold text-slate-700 dark:text-slate-200 mb-2">
                    {t('Transaction History')} ({selectedPartyTx.length})
                  </h4>
                  {selectedPartyTx.length === 0 ? (
                    <div className="p-4 text-center text-slate-500 bg-slate-50 dark:bg-slate-800/60 rounded-2xl">
                      {t('No transactions recorded yet.')}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {selectedPartyTx.map((tx) => (
                        <div key={tx.id} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white truncate">{tx.type.replace(/_/g, ' ')}</div>
                            <div className="text-[10px] font-mono text-slate-500 ltr-keep">
                              {tx.date} · {tx.referenceInvoice || tx.notes || '—'}
                            </div>
                          </div>
                          <div className="font-mono font-black ltr-keep shrink-0">
                            {currency} {Number(tx.amount || 0).toFixed(2)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
