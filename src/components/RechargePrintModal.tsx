import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download } from 'lucide-react';
import {
  RechargeCustomColumn,
  RechargeMonthClosing,
  RechargeTransaction,
} from '../types/recharge';
import { EmployeeUser } from '../types/erp';
import { BillPrinterProfile } from '../services/printerProfileService';
import { formatAmountPlain, formatMonthLabel, formatQar } from '../services/rechargeService';
import { formatQatarDateTime } from '../utils/qatarDate';
import { printElementInHiddenIframe } from '../utils/directPrint';
import { UnifiedPrintHeader } from './UnifiedPrintHeader';
import { UnifiedPrintModalChrome } from './UnifiedPrintModalChrome';
import { resolveCommonPrintHeaderData } from '../utils/commonPrintHeader';
import { erpStore } from '../services/erpStore';

export type RechargePrintPayload =
  | {
      type: 'monthly_invoice';
      closing: RechargeMonthClosing;
      shopName: string;
      branchName: string;
      branchPhone?: string;
      branchAddress?: string;
    }
  | {
      type: 'transaction_receipt';
      tx: RechargeTransaction;
      customColumns: RechargeCustomColumn[];
      shopName: string;
      branchName: string;
      branchPhone?: string;
    }
  | {
      type: 'report';
      title: string;
      subtitle: string;
      shopName: string;
      branchName: string;
      periodLabel: string;
      summaryItems: { label: string; value: string }[];
      headers: string[];
      rows: string[][];
      totalsRow?: string[];
    };

interface RechargePrintModalProps {
  payload: RechargePrintPayload;
  currentUser?: EmployeeUser | null;
  onClose: () => void;
}

export const RechargePrintModal: React.FC<RechargePrintModalProps> = ({
  payload,
  currentUser,
  onClose,
}) => {
  const currency = erpStore.settings.currency || 'QAR';
  const [paperSize, setPaperSize] = useState<'a4' | '76mm'>(
    payload.type === 'transaction_receipt' ? '76mm' : 'a4'
  );
  const [selectedPrinterName, setSelectedPrinterName] = useState<string | undefined>(undefined);
  const printRef = useRef<HTMLDivElement>(null);

  const handlePrint = (forceA4Pdf = false) => {
    const isThermal = !forceA4Pdf && paperSize === '76mm';
    const title =
      payload.type === 'monthly_invoice'
        ? `${payload.closing.invoiceNumber}_Monthly_Recharge_Closing_${payload.closing.monthKey}`
        : payload.type === 'transaction_receipt'
          ? `Recharge_Receipt_${payload.tx.receiptNumber}`
          : payload.title.replace(/\s+/g, '_');

    printElementInHiddenIframe(printRef.current, {
      title,
      printerName: selectedPrinterName,
      pageCss: isThermal ? 'size: 76mm auto; margin: 2mm;' : 'size: A4 portrait; margin: 10mm;',
      extraCss: isThermal
        ? `
          body { width: 72mm !important; background: #FFFFFF !important; font-size: 11px !important; }
          .print-sheet { width: 72mm !important; padding: 2mm !important; border: none !important; box-shadow: none !important; background: #FFFFFF !important; }
        `
        : `
          body { background: #FFFFFF !important; }
          .print-sheet { width: 100% !important; padding: 0 !important; border: none !important; box-shadow: none !important; background: #FFFFFF !important; }
        `,
    });
  };

  const docTitle =
    payload.type === 'monthly_invoice'
      ? `RECHARGE CLOSING · ${payload.closing.invoiceNumber}`
      : payload.type === 'transaction_receipt'
        ? `RECHARGE RECEIPT · ${payload.tx.receiptNumber}`
        : payload.title;

  const branchId =
    payload.type === 'monthly_invoice'
      ? payload.closing.branchId
      : payload.type === 'transaction_receipt'
        ? payload.tx.branchId
        : undefined;

  const modalContent = (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 p-2 sm:p-4 backdrop-blur-[1px]">
      <div className="flex h-[95vh] max-h-[95vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <UnifiedPrintModalChrome
          documentTitle={docTitle}
          branchTitle={payload.branchName || payload.shopName}
          branchId={branchId}
          currentUser={currentUser}
          activePaperLabel={paperSize === '76mm' ? '76mm' : 'A4'}
          formatOptions={[
            { id: 'a4', label: 'A4 Sheet' },
            { id: '76mm', label: '76mm TM-U220' },
          ]}
          activeFormatId={paperSize}
          onSelectFormat={(id) => setPaperSize(id === '76mm' ? '76mm' : 'a4')}
          activeRollWidthMm={76}
          onPrinterProfileApplied={(prof) => {
            const billProf = prof as BillPrinterProfile;
            if (billProf.printerName) setSelectedPrinterName(billProf.printerName);
            setPaperSize(
              billProf.paperSize === 'A4' || billProf.paperSize === 'HALF_A4' ? 'a4' : '76mm'
            );
          }}
          onTestPrint={() => handlePrint(false)}
          onPrint={() => handlePrint(false)}
          extraRightControls={
            <button
              type="button"
              onClick={() => {
                if (paperSize !== 'a4') {
                  setPaperSize('a4');
                  window.setTimeout(() => handlePrint(true), 80);
                } else {
                  handlePrint(true);
                }
              }}
              className="flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 px-3 py-1.5 text-xs font-bold text-white shadow-sm whitespace-nowrap shrink-0 transition"
              title="Open print dialog and choose Save as PDF"
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </button>
          }
          onClose={onClose}
        />

        {/* Printable Document Preview */}
        <div className="flex-1 overflow-auto bg-slate-100 p-4">
          <div
            ref={printRef}
            data-erp-print-surface="true"
            className={`print-sheet erp-common-print-doc mx-auto bg-white text-black shadow-sm ${
              paperSize === '76mm'
                ? 'w-[300px] border border-dashed border-slate-400 p-3 text-[11px]'
                : 'w-full max-w-[780px] border border-slate-300 p-6 text-xs'
            }`}
          >
            {payload.type === 'monthly_invoice' && (
              <div>
                <UnifiedPrintHeader
                  documentTitle="Consolidated Monthly Recharge Closing Invoice"
                  subtitle={formatMonthLabel(payload.closing.monthKey)}
                  branchId={payload.closing.branchId}
                />

                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 border-b border-slate-300 pb-3 text-[11px]">
                  <div>
                    <span className="font-semibold text-slate-600">Invoice No:</span>{' '}
                    <span className="font-bold">{payload.closing.invoiceNumber}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-600">Closing Month:</span>{' '}
                    <span className="font-bold">{formatMonthLabel(payload.closing.monthKey)}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-600">Closed By:</span>{' '}
                    <span className="font-bold">
                      {payload.closing.closedByUserName} ({payload.closing.closedByRole})
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-600">Closed At:</span>{' '}
                    <span className="font-bold">{formatQatarDateTime(payload.closing.closedAt)}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-600">Status:</span>{' '}
                    <span className="font-bold">{payload.closing.status}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-600">Total Transactions:</span>{' '}
                    <span className="font-bold tabular-nums">{payload.closing.totalTransactions}</span>
                  </div>
                </div>

                {paperSize === 'a4' ? (
                  <table className="mt-3 w-full border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 text-left">
                        <th className="border border-slate-400 px-2 py-1.5 font-bold">Operator / Machine</th>
                        <th className="border border-slate-400 px-2 py-1.5 text-right font-bold">Opening</th>
                        <th className="border border-slate-400 px-2 py-1.5 text-right font-bold">Add Money</th>
                        <th className="border border-slate-400 px-2 py-1.5 text-right font-bold">Recharge Sales</th>
                        <th className="border border-slate-400 px-2 py-1.5 text-right font-bold">Collected</th>
                        <th className="border border-slate-400 px-2 py-1.5 text-right font-bold">Net Profit</th>
                        <th className="border border-slate-400 px-2 py-1.5 text-right font-bold">Closing Bal</th>
                        <th className="border border-slate-400 px-2 py-1.5 text-center font-bold">Txns</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payload.closing.operatorSummaries.map((op) => (
                        <tr key={op.operatorId}>
                          <td className="border border-slate-300 px-2 py-1.5 font-semibold">{op.operatorName}</td>
                          <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                            {formatAmountPlain(op.openingBalance)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                            {formatAmountPlain(op.moneyAdded)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-right font-semibold tabular-nums">
                            {formatAmountPlain(op.totalRecharge)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-right tabular-nums">
                            {formatAmountPlain(op.totalCollected)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-right font-bold tabular-nums">
                            {formatAmountPlain(op.totalProfit)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-right font-semibold tabular-nums">
                            {formatAmountPlain(op.closingBalance)}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-center tabular-nums">
                            {op.transactionCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-200 font-extrabold">
                        <td className="border border-slate-400 px-2 py-2">CONSOLIDATED TOTAL ({currency})</td>
                        <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">
                          {formatAmountPlain(payload.closing.totalOpeningBalance)}
                        </td>
                        <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">
                          {formatAmountPlain(payload.closing.totalMoneyAdded)}
                        </td>
                        <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">
                          {formatAmountPlain(payload.closing.totalRechargeSales)}
                        </td>
                        <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">
                          {formatAmountPlain(payload.closing.totalCollected)}
                        </td>
                        <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">
                          {formatAmountPlain(payload.closing.totalMonthlyProfit)}
                        </td>
                        <td className="border border-slate-400 px-2 py-2 text-right tabular-nums">
                          {formatAmountPlain(payload.closing.totalClosingBalance)}
                        </td>
                        <td className="border border-slate-400 px-2 py-2 text-center tabular-nums">
                          {payload.closing.totalTransactions}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                ) : (
                  <div className="mt-2 space-y-2 border-b border-dashed border-slate-500 pb-2">
                    {payload.closing.operatorSummaries.map((op) => (
                      <div key={op.operatorId} className="border-b border-dotted border-slate-400 pb-1.5">
                        <div className="font-bold uppercase">{op.operatorName} ({op.transactionCount} txns)</div>
                        <div className="flex justify-between">
                          <span>Open / Added:</span>
                          <span>
                            {formatAmountPlain(op.openingBalance)} / +{formatAmountPlain(op.moneyAdded)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Recharge / Profit:</span>
                          <span>
                            {formatAmountPlain(op.totalRecharge)} / {formatAmountPlain(op.totalProfit)}
                          </span>
                        </div>
                        <div className="flex justify-between font-bold">
                          <span>Closing Bal:</span>
                          <span>{formatQar(op.closingBalance, currency)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="mt-4 grid grid-cols-1 gap-3 border-t-2 border-slate-900 pt-3 sm:grid-cols-3">
                  <div className="rounded border border-slate-400 p-2.5">
                    <div className="text-[10px] font-bold uppercase text-slate-600">Total Recharge Sales</div>
                    <div className="text-base font-extrabold tabular-nums">
                      {formatQar(payload.closing.totalRechargeSales, currency)}
                    </div>
                  </div>
                  <div className="rounded border border-slate-900 bg-slate-100 p-2.5">
                    <div className="text-[10px] font-bold uppercase text-slate-700">
                      Total Recharge Profit (Transferred)
                    </div>
                    <div className="text-base font-extrabold tabular-nums">
                      {formatQar(payload.closing.totalMonthlyProfit, currency)}
                    </div>
                  </div>
                  <div className="rounded border border-slate-400 p-2.5">
                    <div className="text-[10px] font-bold uppercase text-slate-600">Closing Machine Balances</div>
                    <div className="text-base font-extrabold tabular-nums">
                      {formatQar(payload.closing.totalClosingBalance, currency)}
                    </div>
                  </div>
                </div>

                {/* Original-Date Daily Profit Transfer Breakdown */}
                {paperSize === 'a4' &&
                  Array.isArray(payload.closing.dailyBreakdown) &&
                  payload.closing.dailyBreakdown.length > 0 && (
                    <div className="mt-4">
                      <div className="mb-1 text-[11px] font-extrabold uppercase tracking-wide text-slate-800">
                        Daily Profit Transfer Breakdown (Posted to Original Transaction Dates)
                      </div>
                      <table className="w-full border-collapse text-[10px]">
                        <thead>
                          <tr className="bg-slate-100 text-left">
                            <th className="border border-slate-400 px-2 py-1 font-bold">Transaction Date</th>
                            <th className="border border-slate-400 px-2 py-1 text-center font-bold">Txns</th>
                            <th className="border border-slate-400 px-2 py-1 text-right font-bold">Recharge Sales ({currency})</th>
                            <th className="border border-slate-400 px-2 py-1 text-right font-bold">Recharge Profit ({currency})</th>
                            <th className="border border-slate-400 px-2 py-1 font-bold">ERP Transfer Category</th>
                          </tr>
                        </thead>
                        <tbody>
                          {payload.closing.dailyBreakdown.map((day) => (
                            <tr key={day.date}>
                              <td className="border border-slate-300 px-2 py-1 font-mono font-semibold">{day.date}</td>
                              <td className="border border-slate-300 px-2 py-1 text-center tabular-nums">
                                {day.transactionCount}
                              </td>
                              <td className="border border-slate-300 px-2 py-1 text-right tabular-nums">
                                {formatAmountPlain(day.totalRechargeSales)}
                              </td>
                              <td className="border border-slate-300 px-2 py-1 text-right font-bold tabular-nums">
                                {formatAmountPlain(day.totalRechargeProfit)}
                              </td>
                              <td className="border border-slate-300 px-2 py-1">
                                Recharge Profit ({payload.closing.transferStatus || 'TRANSFERRED'})
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-300 pt-3 text-[10px] text-slate-700">
                  <div>
                    <div>
                      <strong>Transfer Status:</strong>{' '}
                      {payload.closing.transferStatus === 'REVERSED'
                        ? 'Reversed (Month Reopened)'
                        : `Transferred to ERP Daily Profit (${payload.closing.dailyBreakdown?.length || 1} date posting(s))`}
                    </div>
                    <div>
                      <strong>Category Separation:</strong> Recharge Sales &amp; Recharge Profit kept strictly separate from Mobile, Watch, Accessories &amp; Service.
                    </div>
                  </div>
                  <div className="text-right">
                    <div>
                      <strong>Closed By:</strong> {payload.closing.closedByUserName} ({payload.closing.closedByRole})
                    </div>
                    <div>
                      <strong>Closing Date &amp; Time:</strong> {formatQatarDateTime(payload.closing.closedAt)}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {payload.type === 'transaction_receipt' && (() => {
              const rxHdr = resolveCommonPrintHeaderData(payload.tx.branchId, {
                shopNameEn: payload.shopName,
                branchTitle: payload.branchName,
                phone: payload.branchPhone,
              });
              return (
              <div className="erp-common-print-thermal" data-erp-print-surface="true">
                <UnifiedPrintHeader
                  layout="thermal"
                  branchId={payload.tx.branchId}
                  documentTitle="RECHARGE RECEIPT"
                  documentNumber={payload.tx.receiptNumber}
                />

                <div className="mt-2 space-y-1 border-b border-dashed border-slate-600 pb-2">
                  <div className="flex justify-between">
                    <span>Receipt #:</span>
                    <span className="font-bold">{payload.tx.receiptNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Date/Time:</span>
                    <span>{formatQatarDateTime(payload.tx.timestamp)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Operator:</span>
                    <span className="font-bold">{payload.tx.operatorName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Payment:</span>
                    <span className="uppercase">{payload.tx.paymentMethod.replace('_', ' ')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Cashier:</span>
                    <span>{payload.tx.employeeName}</span>
                  </div>
                  {payload.customColumns
                    .filter((c) => c.visible && payload.tx.customFields?.[c.key] !== undefined)
                    .map((c) => (
                      <div key={c.key} className="flex justify-between">
                        <span>{c.label}:</span>
                        <span>{String(payload.tx.customFields[c.key])}</span>
                      </div>
                    ))}
                </div>

                <div className="mt-2 space-y-1 border-b border-dashed border-slate-600 pb-2 text-xs">
                  <div className="flex justify-between font-bold">
                    <span>RECHARGE AMOUNT:</span>
                    <span className="tabular-nums">{formatQar(payload.tx.rechargeAmount, currency)}</span>
                  </div>
                  <div className="flex justify-between font-extrabold">
                    <span>AMOUNT PAID:</span>
                    <span className="tabular-nums">{formatQar(payload.tx.customerPaid, currency)}</span>
                  </div>
                </div>

                {payload.tx.notes && (
                  <div className="mt-2 text-[10px]">
                    <span className="font-bold">Notes:</span> {payload.tx.notes}
                  </div>
                )}

                <div className="mt-3 text-center text-[10px] text-slate-600">
                  <div>Thank you for your business!</div>
                  <div className="mt-1 text-[8.5px] leading-tight text-slate-500">
                    <div>Power by Billing App</div>
                    <div>Create by Jahangir</div>
                  </div>
                </div>
              </div>
              );
            })()}

            {payload.type === 'report' && (
              <div>
                <UnifiedPrintHeader
                  documentTitle={payload.title}
                  subtitle={`${payload.subtitle} · Period: ${payload.periodLabel}`}
                />

                {payload.summaryItems.length > 0 && (
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {payload.summaryItems.map((s) => (
                      <div key={s.label} className="rounded border border-slate-300 p-2">
                        <div className="text-[10px] font-semibold uppercase text-slate-600">{s.label}</div>
                        <div className="text-xs font-extrabold tabular-nums">{s.value}</div>
                      </div>
                    ))}
                  </div>
                )}

                <table className="mt-3 w-full border-collapse text-[10px]">
                  <thead>
                    <tr className="bg-slate-100">
                      {payload.headers.map((h) => (
                        <th key={h} className="border border-slate-400 px-1.5 py-1 text-left font-bold">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {payload.rows.map((row, idx) => (
                      <tr key={idx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx} className="border border-slate-300 px-1.5 py-1 tabular-nums">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                  {payload.totalsRow && (
                    <tfoot>
                      <tr className="bg-slate-200 font-extrabold">
                        {payload.totalsRow.map((cell, cIdx) => (
                          <td key={cIdx} className="border border-slate-400 px-1.5 py-1.5 tabular-nums">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
