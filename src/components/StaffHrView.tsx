import React, { useRef, useState } from 'react';
import { Banknote, Printer, CheckCircle2, X, ArrowLeft } from 'lucide-react';
import { EmployeeUser, PaymentMethod, SalaryPayment } from '../types/erp';
import { erpStore } from '../services/erpStore';
import { isReadOnlySupervisor } from '../services/security';
import { getQatarMonthKey, getQatarTodayYmd } from '../utils/qatarDate';
import { useLanguage } from '../i18n/LanguageContext';
import { DocumentActionBar } from './DocumentActionBar';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { UnifiedPrintHeader } from './UnifiedPrintHeader';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';

interface StaffHrViewProps {
  currentUser: EmployeeUser;
  onBack?: () => void;
}

export const StaffHrView: React.FC<StaffHrViewProps> = ({ currentUser, onBack }) => {
  const { t, dir, isRtl } = useLanguage();
  const isReadOnly = isReadOnlySupervisor(currentUser.role);
  const activeBranchId = erpStore.activeBranchId === 'ALL' ? erpStore.getDefaultBranchId(currentUser.branchId) : erpStore.activeBranchId;

  const [selectedEmpId, setSelectedEmpId] = useState(erpStore.employees[1]?.id || erpStore.employees[0]?.id || '');

  // Advance Loan state
  const [advAmount, setAdvAmount] = useState('');
  const [advDeduct, setAdvDeduct] = useState('');
  const [advReason, setAdvReason] = useState('');

  // Salary Payroll state
  const [salMonth, setSalMonth] = useState(getQatarMonthKey());
  const [unpaidLeaves, setUnpaidLeaves] = useState(0);
  const [otherDeductions, setOtherDeductions] = useState(0);
  const [salMethod, setSalMethod] = useState<PaymentMethod>('bank_transfer');
  const [printSal, setPrintSal] = useState<SalaryPayment | null>(null);
  const [salaryPaperSize, setSalaryPaperSize] = useState<'A5' | 'A4' | '76mm'>('A5');
  const salaryPrintRef = useRef<HTMLDivElement>(null);
  const salaryPageCss =
    salaryPaperSize === '76mm'
      ? 'size: 76mm auto; margin: 2mm;'
      : salaryPaperSize === 'A4'
      ? 'size: A4 portrait; margin: 10mm;'
      : 'size: A5 portrait; margin: 8mm;';
  const salaryPreviewWidth =
    salaryPaperSize === '76mm'
      ? 'max-w-[300px]'
      : salaryPaperSize === 'A4'
      ? 'max-w-xl'
      : 'max-w-md';

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const employees = erpStore.filterByBranch(erpStore.employees);
  const targetEmp = employees.find((e) => e.id === selectedEmpId) || employees[0];
  const baseSalary = targetEmp?.monthlySalary || 3500;
  const activeAdvances = erpStore.advanceLoans.filter((a) => a.employeeId === targetEmp?.id && a.remainingBalance > 0);
  const scheduledAdvDeduct = activeAdvances.reduce((s, a) => s + Math.min(a.remainingBalance, a.monthlyDeduction), 0);
  const leaveDeduction = Math.round((baseSalary / 30) * unpaidLeaves);
  const netPayable = Math.max(0, baseSalary - scheduledAdvDeduct - leaveDeduction - otherDeductions);

  const handleIssueAdvance = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (isReadOnly) { setErrorMsg(t('Supervisor is Read-Only.')); return; }
    if (!targetEmp || !advAmount) { setErrorMsg(t('Select employee & advance amount.')); return; }
    try {
      erpStore.recordAdvanceLoan(
        {
          branchId: targetEmp.branchId || activeBranchId,
          employeeId: targetEmp.id,
          employeeName: targetEmp.name,
          advanceDate: getQatarTodayYmd(),
          amount: Number(advAmount),
          monthlyDeduction: Number(advDeduct || Number(advAmount) / 2),
          reason: advReason || 'Staff advance',
          approvedBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );
      setSuccessMsg(`${t('Advance')} QAR ${advAmount} ${t('recorded for')} ${targetEmp.name}.`);
      setAdvAmount('');
      setAdvDeduct('');
      setAdvReason('');
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  const handlePaySalary = () => {
    setErrorMsg(null);
    if (isReadOnly) { setErrorMsg(t('Supervisor is Read-Only.')); return; }
    if (!targetEmp) return;
    try {
      const paid = erpStore.payMonthlySalary(
        {
          branchId: targetEmp.branchId || activeBranchId,
          employeeId: targetEmp.id,
          employeeName: targetEmp.name,
          month: salMonth,
          baseSalary,
          workingDays: 30 - unpaidLeaves,
          paidLeaveDays: 0,
          unpaidLeaveDays: unpaidLeaves,
          advanceDeduction: scheduledAdvDeduct,
          otherDeductions: otherDeductions + leaveDeduction,
          netPayable,
          paymentMethod: salMethod,
          paidDate: getQatarTodayYmd(),
          paidBy: currentUser.name,
        },
        currentUser.name,
        currentUser.role
      );
      setSuccessMsg(`${t('Salary Voucher')} ${paid.voucherNumber} ${t('paid cleanly to')} ${paid.employeeName}.`);
      setPrintSal(paid);
    } catch (err: any) {
      setErrorMsg(err.message);
    }
  };

  return (
    <div dir={dir} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <ArrowLeft className={`w-4 h-4 ${isRtl ? 'rotate-180' : ''}`} /> {t('Back')}
            </button>
          )}
          <div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Banknote className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              {t('Staff Advance Loans & Monthly Payroll')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('Manage staff advance installments, prevent duplicate monthly salaries, and print salary payment vouchers')}
            </p>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-200 text-xs flex justify-between">
          <span>{errorMsg}</span><button onClick={() => setErrorMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}
      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-200 text-xs flex justify-between">
          <span>{successMsg}</span><button onClick={() => setSuccessMsg(null)}><X className="w-4 h-4" /></button>
        </div>
      )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Advance Loan & Payroll Calculator */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('Pay Monthly Salary (With Auto Loan Deduction)')}</h3>
              <div>
                <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Select Employee')}</label>
                <select value={selectedEmpId} onChange={(e) => setSelectedEmpId(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white">
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.name} ({t('Base')}: QAR {e.monthlySalary || 3500})</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Salary Month')}</label>
                  <input type="month" value={salMonth} onChange={(e) => setSalMonth(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" dir="ltr" />
                </div>
                <div>
                  <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">{t('Unpaid Leave Days')}</label>
                  <input type="number" min={0} value={unpaidLeaves} onChange={(e) => setUnpaidLeaves(Number(e.target.value))} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" dir="ltr" />
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5 text-slate-700 dark:text-slate-300">
                <div className="flex justify-between"><span>{t('Base Monthly Salary')}:</span><span className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">QAR {baseSalary.toFixed(2)}</span></div>
                <div className="flex justify-between text-amber-600 dark:text-amber-400"><span>{t('Auto Advance Deduction')}:</span><span className="font-mono" dir="ltr">- QAR {scheduledAdvDeduct.toFixed(2)}</span></div>
                <div className="flex justify-between text-rose-600 dark:text-rose-400"><span>{t('Unpaid Leave Deduction')}:</span><span className="font-mono" dir="ltr">- QAR {leaveDeduction.toFixed(2)}</span></div>
                <div className="flex justify-between text-sm font-bold text-emerald-600 dark:text-emerald-400 border-t border-slate-200 dark:border-slate-800 pt-1.5">
                  <span>{t('Net Payable Salary')}:</span><span className="font-mono" dir="ltr">QAR {netPayable.toFixed(2)}</span>
                </div>
              </div>
              <button disabled={isReadOnly} onClick={handlePaySalary} className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 shadow">
                <CheckCircle2 className="w-4 h-4" /> {t('Pay Salary & Print Voucher')}
              </button>
            </div>

            <form onSubmit={handleIssueAdvance} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3 text-xs">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">{t('Issue Staff Advance Loan')}</h3>
              <div className="grid grid-cols-2 gap-2.5">
                <input type="number" value={advAmount} onChange={(e) => setAdvAmount(e.target.value)} placeholder={t('Advance Amount (QAR)')} className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" dir="ltr" />
                <input type="number" value={advDeduct} onChange={(e) => setAdvDeduct(e.target.value)} placeholder={t('Monthly Deduction')} className="bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono" dir="ltr" />
              </div>
              <input value={advReason} onChange={(e) => setAdvReason(e.target.value)} placeholder={t('Advance reason...')} className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-800 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white" />
              <button type="submit" disabled={isReadOnly} className="w-full py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl font-bold disabled:opacity-50 shadow">
                {t('Issue Advance Loan')}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm overflow-x-auto">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">{t('Salary Vouchers History')}</h3>
              <table className="w-full text-start text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-2.5 text-start">{t('Voucher #')}</th>
                    <th className="p-2.5 text-start">{t('Employee')}</th>
                    <th className="p-2.5 text-start">{t('Month')}</th>
                    <th className="p-2.5 text-end">{t('Net Paid')}</th>
                    <th className="p-2.5 text-end">{t('Print')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {erpStore.salaryPayments.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-2.5 font-mono text-cyan-600 dark:text-cyan-400 font-bold" dir="ltr">{s.voucherNumber}</td>
                      <td className="p-2.5 text-slate-900 dark:text-white font-semibold">{s.employeeName}</td>
                      <td className="p-2.5 font-mono text-slate-600 dark:text-slate-300" dir="ltr">{s.month}</td>
                      <td className="p-2.5 text-end font-mono text-emerald-600 dark:text-emerald-400 font-bold" dir="ltr">QAR {s.netPayable.toFixed(2)}</td>
                      <td className="p-2.5 text-end">
                        <button onClick={() => setPrintSal(s)} className="px-2.5 py-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1">
                          <Printer className="w-3 h-3" /> {t('Slip')}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {erpStore.salaryPayments.length === 0 && (
                    <tr><td colSpan={5} className="p-5 text-center text-slate-500">{t('No monthly salary payments recorded yet.')}</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm overflow-x-auto">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">{t('Active Employee Advance Balances')}</h3>
              <table className="w-full text-start text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-2.5 text-start">{t('Employee')}</th>
                    <th className="p-2.5 text-start">{t('Reason')}</th>
                    <th className="p-2.5 text-end">{t('Original')}</th>
                    <th className="p-2.5 text-end">{t('Remaining')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {erpStore.advanceLoans.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-2.5 text-slate-900 dark:text-white font-bold">{a.employeeName}</td>
                      <td className="p-2.5 text-slate-500 dark:text-slate-400">{a.reason}</td>
                      <td className="p-2.5 text-end font-mono text-slate-700 dark:text-slate-300" dir="ltr">QAR {a.amount.toFixed(2)}</td>
                      <td className="p-2.5 text-end font-mono text-amber-600 dark:text-amber-400 font-bold" dir="ltr">QAR {a.remainingBalance.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

      {printSal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div dir="ltr" className="bg-white text-slate-900 rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden text-xs shadow-2xl">
            <UnifiedPrintModalChrome
              documentTitle={`SALARY PAYMENT VOUCHER · ${printSal.voucherNumber}`}
              branchTitle={erpStore.getBranchName(printSal.branchId || activeBranchId)}
              branchId={printSal.branchId || activeBranchId}
              currentUser={currentUser}
              activePaperLabel={salaryPaperSize}
              formatOptions={[
                { id: 'A5', label: 'A5 / Half-A4' },
                { id: 'A4', label: 'A4 Sheet' },
                { id: '76mm', label: '76mm TM-U220' },
              ]}
              activeFormatId={salaryPaperSize}
              onSelectFormat={(id) => setSalaryPaperSize(id as 'A5' | 'A4' | '76mm')}
              onTestPrint={() =>
                printElementInHiddenIframe(salaryPrintRef.current, {
                  title: printSal.voucherNumber,
                  pageCss: salaryPageCss,
                  dir: 'ltr',
                })
              }
              onPrint={() =>
                printElementInHiddenIframe(salaryPrintRef.current, {
                  title: printSal.voucherNumber,
                  pageCss: salaryPageCss,
                  dir: 'ltr',
                })
              }
              onClose={() => setPrintSal(null)}
            />
            <div className="flex-1 min-h-0 overflow-y-auto p-5 bg-slate-100">
              <div ref={salaryPrintRef} data-erp-print-surface="true" className={`erp-common-print-doc space-y-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm ${salaryPreviewWidth} mx-auto`}>
                <UnifiedPrintHeader
                  documentTitle="SALARY PAYMENT VOUCHER"
                  branchId={printSal.branchId || activeBranchId}
                  rightMeta={<div className="font-bold">Voucher: {printSal.voucherNumber}</div>}
                />
                <div className="space-y-1.5">
                  <div className="flex justify-between"><span>Employee:</span><span className="font-bold">{printSal.employeeName}</span></div>
                  <div className="flex justify-between"><span>Salary Month:</span><span className="font-mono">{printSal.month}</span></div>
                  <div className="flex justify-between"><span>Base Salary:</span><span className="font-mono">QAR {printSal.baseSalary.toFixed(2)}</span></div>
                  <div className="flex justify-between"><span>Advance Deduction:</span><span className="font-mono text-rose-600">-QAR {printSal.advanceDeduction.toFixed(2)}</span></div>
                  <div className="flex justify-between"><span>Other Deductions:</span><span className="font-mono text-rose-600">-QAR {printSal.otherDeductions.toFixed(2)}</span></div>
                  <div className="flex justify-between font-black text-sm border-t border-slate-200 pt-2"><span>Net Paid:</span><span className="font-mono">QAR {printSal.netPayable.toFixed(2)}</span></div>
                </div>
              </div>
            </div>
            <div dir={dir} className="no-print px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap justify-end items-center gap-2 shrink-0">
              <DocumentActionBar
                compact
                getTargetElement={() => salaryPrintRef.current}
                documentNumber={printSal.voucherNumber}
                branchName={erpStore.getBranchName(printSal.branchId || activeBranchId)}
                documentTitle="Salary Payment Voucher"
                pdfFormat="a5"
                whatsappMessage={`${erpStore.settings.shopNameEn} — Salary Voucher ${printSal.voucherNumber} (${printSal.employeeName}: QAR ${printSal.netPayable.toFixed(2)})`}
                onPrint={() =>
                  printElementInHiddenIframe(salaryPrintRef.current, {
                    title: printSal.voucherNumber,
                    pageCss: 'size: A5 portrait; margin: 8mm;',
                    dir: 'ltr',
                  })
                }
              />
              <button type="button" onClick={() => setPrintSal(null)} className="px-4 py-1.5 bg-slate-200 text-slate-800 rounded-xl font-bold">{t('Close')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
