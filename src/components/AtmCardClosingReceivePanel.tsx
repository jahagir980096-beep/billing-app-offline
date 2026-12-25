import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, CreditCard, Printer, RotateCcw } from 'lucide-react';
import { AtmCardTransaction, EmployeeUser } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { expenseProductAndAtmService } from '../services/expenseProductAndAtmService';
import { useLanguage } from '../i18n/LanguageContext';
import {
  renderCommonPrintFooterHtml,
  renderCommonPrintHeaderHtml,
  resolveCommonPrintHeaderData,
} from '../utils/commonPrintHeader';
import { printHtmlInHiddenIframe } from '../utils/directPrint';

interface AtmCardClosingReceivePanelProps {
  currentUser: EmployeeUser;
  branchId: string;
  liveCardBalance?: number;
}

export const AtmCardClosingReceivePanel: React.FC<AtmCardClosingReceivePanelProps> = ({
  currentUser,
  branchId,
  liveCardBalance = 0,
}) => {
  const { t } = useLanguage();
  const [, setTick] = useState(0);
  const [activeMode, setActiveMode] = useState<'none' | 'close' | 'receive'>('none');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // ATM CARD CASH CLOSE form
  const [closeAmount, setCloseAmount] = useState('');
  const [closeRef, setCloseRef] = useState('');
  const [closeDesc, setCloseDesc] = useState('');

  // ATM CARD CASH RECEIVE form
  const [sendingBranchId, setSendingBranchId] = useState('');
  const [receivingBranchId, setReceivingBranchId] = useState('');
  const [atmRef, setAtmRef] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billAmount, setBillAmount] = useState('');
  const [receivedAmount, setReceivedAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [remarks, setRemarks] = useState('');
  const [receivedBy, setReceivedBy] = useState(currentUser.name);

  useEffect(() => {
    const unsub = expenseProductAndAtmService.subscribe(() => setTick((v) => v + 1));
    return unsub;
  }, []);

  const activeBranches = erpStore.branches.filter((b) => !b.isDeleted);
  const effectiveBranchId =
    branchId && branchId !== 'ALL' ? branchId : erpStore.getDefaultBranchId(currentUser.branchId);
  const ledger = expenseProductAndAtmService.getBranchAtmLedger(effectiveBranchId);
  const displayAtmBalance = ledger.atmBalance > 0 ? ledger.atmBalance : liveCardBalance;
  const transactions = expenseProductAndAtmService.listAtmTransactions(effectiveBranchId);

  const handlePrintSlip = (tx: AtmCardTransaction) => {
    const typeLabel = tx.type === 'atm_cash_close' ? 'ATM CARD CASH CLOSE' : 'ATM CARD CASH RECEIVE';
    const headerData = resolveCommonPrintHeaderData(tx.branchId || effectiveBranchId);
    const sendingLabel = tx.sendingBranchId ? erpStore.getBranchName(tx.sendingBranchId) : '-';
    const receivingLabel = tx.receivingBranchId ? erpStore.getBranchName(tx.receivingBranchId) : headerData.branchTitle;
    const headerHtml = renderCommonPrintHeaderHtml(headerData, {
      layout: 'thermal76',
      documentTitle: typeLabel,
      documentSubtitle: tx.id,
    });
    const footerHtml = renderCommonPrintFooterHtml(headerData, {
      layout: 'thermal76',
      signatures: ['Received By', 'Authorized By'],
      noteText: 'Official ATM Accounting Slip',
    });
    const bodyHtml = `
      <div class="erp-common-print-thermal print-receipt-76mm" data-erp-print-surface="true" style="width: 72mm; padding: 3mm 2mm;">
        ${headerHtml}
        <div class="erp-common-kv-row"><span>Transaction ID:</span><strong>${tx.id}</strong></div>
        <div class="erp-common-kv-row"><span>Date &amp; Time:</span><span>${tx.paymentDate} ${tx.createdAt.slice(11, 19)}</span></div>
        <div class="erp-common-kv-row"><span>Sending Branch:</span><span>${sendingLabel}</span></div>
        <div class="erp-common-kv-row"><span>Receiving Branch:</span><span>${receivingLabel}</span></div>
        <div class="erp-common-kv-row"><span>Bill Number:</span><span>${tx.billNumber || '-'}</span></div>
        <div class="erp-common-divider"></div>
        <div class="erp-common-kv-row"><span>Bill Amount:</span><strong>QAR ${tx.billAmount.toFixed(2)}</strong></div>
        <div class="erp-common-total-row"><span>Received Amount:</span><span>QAR ${tx.receivedAmount.toFixed(2)}</span></div>
        <div class="erp-common-kv-row"><span>ATM Balance Before:</span><span>QAR ${tx.atmBalanceBefore.toFixed(2)}</span></div>
        <div class="erp-common-kv-row"><span>ATM Balance After:</span><strong>QAR ${tx.atmBalanceAfter.toFixed(2)}</strong></div>
        <div class="erp-common-kv-row"><span>Cash Drawer Before:</span><span>QAR ${tx.cashDrawerBefore.toFixed(2)}</span></div>
        <div class="erp-common-kv-row"><span>Cash Drawer After:</span><strong>QAR ${tx.cashDrawerAfter.toFixed(2)}</strong></div>
        <div class="erp-common-divider"></div>
        <div class="erp-common-kv-row"><span>Received By:</span><span>${tx.receivedBy}</span></div>
        <div class="erp-common-kv-row"><span>Authorized By:</span><span>${tx.authorizedBy}</span></div>
        ${footerHtml}
      </div>
    `;
    printHtmlInHiddenIframe(bodyHtml, {
      title: `${typeLabel} - ${tx.id}`,
      pageCss: 'size: 76mm auto; margin: 2mm;',
      dir: 'ltr',
    });
  };

  const executeAtmClose = (amt: number) => {
    setError(null);
    setSuccess(null);
    if (!window.confirm(`${t('ATM CARD CASH CLOSE?')} (QAR ${amt.toFixed(2)})`)) return;
    try {
      const tx = expenseProductAndAtmService.processAtmCardCashClose({
        branchId: effectiveBranchId,
        amount: amt,
        atmCardReference: closeRef,
        description: closeDesc,
        authorizedBy: currentUser.name,
        currentAtmBalanceOverride: displayAtmBalance,
      });
      setCloseAmount('');
      setCloseRef('');
      setCloseDesc('');
      setActiveMode('none');
      setSuccess(
        `ATM CARD CASH CLOSE (${tx.id}): ATM Balance QAR ${tx.atmBalanceAfter.toFixed(2)} · Cash Drawer +QAR ${tx.receivedAmount.toFixed(2)}`
      );
    } catch (err: any) {
      setError(err?.message || t('ATM Card Cash Close failed.'));
    }
  };

  const handleAtmReceiveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const bAmt = Number(billAmount) || 0;
    const rAmt = Number(receivedAmount) || 0;
    if (
      !window.confirm(
        `${t('Confirm ATM CARD CASH RECEIVE?')} Bill: QAR ${bAmt.toFixed(2)} | Received: QAR ${rAmt.toFixed(2)}`
      )
    ) {
      return;
    }
    try {
      const tx = expenseProductAndAtmService.processAtmCardCashReceive({
        sendingBranchId,
        receivingBranchId: receivingBranchId || effectiveBranchId,
        atmCardReference: atmRef,
        billNumber,
        billAmount: bAmt,
        receivedAmount: rAmt,
        paymentDate,
        description: remarks,
        receivedBy,
        authorizedBy: currentUser.name,
      });
      setBillNumber('');
      setBillAmount('');
      setReceivedAmount('');
      setRemarks('');
      setActiveMode('none');
      setSuccess(
        `ATM CARD CASH RECEIVE (${tx.id}): QAR ${tx.receivedAmount.toFixed(2)} transferred cleanly between branches.`
      );
    } catch (err: any) {
      setError(err?.message || t('ATM Card Cash Receive failed.'));
    }
  };

  const handleCancelTx = (txId: string) => {
    if (!window.confirm(t('Cancel & reverse this ATM transaction on all affected branches?'))) return;
    setError(null);
    setSuccess(null);
    try {
      const tx = expenseProductAndAtmService.cancelAtmCardTransaction(txId, currentUser.name);
      setSuccess(`${t('Transaction reversed')}: ${tx.id}`);
    } catch (err: any) {
      setError(err?.message || t('Failed to reverse transaction.'));
    }
  };

  return (
    <div
      data-erp-atm-closing-receive-panel="true"
      className="mt-4 rounded-2xl border border-indigo-200 dark:border-indigo-900/70 bg-white dark:bg-slate-900/95 p-4 shadow-sm space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2.5">
        <div>
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>{t('ATM CARD CLOSING & CASH RECEIVE')}</span>
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {t('Pending ATM Balance')}:{' '}
            <strong className="font-mono text-indigo-700 dark:text-indigo-300">
              QAR {displayAtmBalance.toFixed(2)}
            </strong>{' '}
            · {t('Cash Drawer ATM Adj')}:{' '}
            <strong className="font-mono text-emerald-700 dark:text-emerald-400">
              QAR {ledger.cashDrawerAdjustment.toFixed(2)}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-erp-atm-cash-close-btn="true"
            onClick={() => {
              setActiveMode(activeMode === 'close' ? 'none' : 'close');
              setCloseAmount(displayAtmBalance > 0 ? String(displayAtmBalance) : '');
            }}
            onDoubleClick={() => {
              if (displayAtmBalance > 0) executeAtmClose(displayAtmBalance);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black shadow-sm"
            title={t('Click to open or Double-Click to quick-close pending ATM balance')}
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>{t('ATM CARD CASH CLOSE')}</span>
          </button>

          <button
            type="button"
            data-erp-atm-cash-receive-btn="true"
            onClick={() => {
              setActiveMode(activeMode === 'receive' ? 'none' : 'receive');
              setReceivingBranchId(effectiveBranchId);
              const other = activeBranches.find((b) => b.id !== effectiveBranchId);
              if (other && !sendingBranchId) setSendingBranchId(other.id);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-sm"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>{t('ATM CARD CASH RECEIVE')}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}
      {success && (
        <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          {success}
        </div>
      )}

      {/* A. ATM CARD CASH CLOSE FORM */}
      {activeMode === 'close' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            executeAtmClose(Number(closeAmount) || 0);
          }}
          className="p-3 rounded-xl bg-indigo-50/50 dark:bg-slate-950 border border-indigo-200 dark:border-indigo-900 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs"
        >
          <input
            type="number"
            min="0.01"
            step="any"
            required
            value={closeAmount}
            onChange={(e) => setCloseAmount(e.target.value)}
            placeholder={t('Amount to Close (QAR)')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white font-mono"
          />
          <input
            type="text"
            value={closeRef}
            onChange={(e) => setCloseRef(e.target.value)}
            placeholder={t('ATM Card Reference')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
          />
          <input
            type="text"
            value={closeDesc}
            onChange={(e) => setCloseDesc(e.target.value)}
            placeholder={t('Remarks')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
          />
          <button
            type="submit"
            className="rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-black px-3 py-2"
          >
            {t('Confirm ATM Cash Close')}
          </button>
        </form>
      )}

      {/* B. ATM CARD CASH RECEIVE FORM */}
      {activeMode === 'receive' && (
        <form
          onSubmit={handleAtmReceiveSubmit}
          className="p-3 rounded-xl bg-emerald-50/50 dark:bg-slate-950 border border-emerald-200 dark:border-emerald-900 grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs"
        >
          <select
            required
            value={sendingBranchId}
            onChange={(e) => setSendingBranchId(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
          >
            <option value="">{t('Select Sending Branch / Shop')}</option>
            {activeBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.branchCode})
              </option>
            ))}
          </select>

          <select
            required
            value={receivingBranchId || effectiveBranchId}
            onChange={(e) => setReceivingBranchId(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
          >
            {activeBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.branchCode})
              </option>
            ))}
          </select>

          <input
            type="text"
            value={atmRef}
            onChange={(e) => setAtmRef(e.target.value)}
            placeholder={t('ATM Card Reference')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
          />

          <input
            type="text"
            required
            value={billNumber}
            onChange={(e) => setBillNumber(e.target.value)}
            placeholder={t('Bill Number / Invoice Number *')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white font-mono"
          />

          <input
            type="number"
            min="0.01"
            step="any"
            required
            value={billAmount}
            onChange={(e) => setBillAmount(e.target.value)}
            placeholder={t('Bill Amount (QAR) *')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white font-mono"
          />

          <input
            type="number"
            min="0.01"
            step="any"
            required
            value={receivedAmount}
            onChange={(e) => setReceivedAmount(e.target.value)}
            placeholder={t('Received Amount (QAR) *')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white font-mono"
          />

          <input
            type="date"
            value={paymentDate}
            onChange={(e) => setPaymentDate(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
          />

          <input
            type="text"
            value={receivedBy}
            onChange={(e) => setReceivedBy(e.target.value)}
            placeholder={t('Received By')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
          />

          <input
            type="text"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder={t('Description / Remarks')}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
          />

          <div className="sm:col-span-3 flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setActiveMode('none')}
              className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
            >
              {t('Cancel')}
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-black"
            >
              {t('Confirm ATM Cash Receive')}
            </button>
          </div>
        </form>
      )}

      {/* ATM Transaction Audit History with Print Slip & Cancel/Reverse */}
      {transactions.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <th className="py-1.5 pr-2">{t('ID')}</th>
                <th className="py-1.5 pr-2">{t('Type')}</th>
                <th className="py-1.5 pr-2">{t('Bill #')}</th>
                <th className="py-1.5 pr-2">{t('Amount')}</th>
                <th className="py-1.5 pr-2">{t('Date')}</th>
                <th className="py-1.5 pr-2">{t('Status')}</th>
                <th className="py-1.5 text-right">{t('Actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {transactions.slice(0, 10).map((tx) => (
                <tr key={tx.id}>
                  <td className="py-1.5 pr-2 font-mono font-bold">{tx.id}</td>
                  <td className="py-1.5 pr-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        tx.type === 'atm_cash_close'
                          ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300'
                          : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      }`}
                    >
                      {tx.type === 'atm_cash_close' ? 'ATM CASH CLOSE' : 'ATM CASH RECEIVE'}
                    </span>
                  </td>
                  <td className="py-1.5 pr-2 font-mono">{tx.billNumber || '-'}</td>
                  <td className="py-1.5 pr-2 font-mono font-bold">QAR {tx.receivedAmount.toFixed(2)}</td>
                  <td className="py-1.5 pr-2">{tx.paymentDate}</td>
                  <td className="py-1.5 pr-2 uppercase font-bold text-[10px]">{tx.status}</td>
                  <td className="py-1.5 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handlePrintSlip(tx)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[11px] font-bold"
                    >
                      <Printer className="w-3 h-3" />
                      <span>{t('Print')}</span>
                    </button>
                    {tx.status === 'completed' && (
                      <button
                        type="button"
                        onClick={() => handleCancelTx(tx.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-[11px] font-bold"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>{t('Reverse')}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
