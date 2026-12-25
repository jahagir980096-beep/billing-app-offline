import { beforeEach, describe, expect, it } from 'vitest';
import { erpStore } from '../erpStore';
import {
  buildCashClosingPayloadFromContext,
  buildDedicatedA4SheetHtmlAndCss,
  buildThermalSlipHtmlAndCss,
} from '../../components/CashClosingPrintModal';
import { computeReceiptPrintMetrics } from '../receiptPrintAdjustmentService';
import { buildEpsonTmU220DualCopyEscPosDocument } from '../epsonTmU220Engine';
import { UI_PHRASES } from '../../i18n/uiPhrases';

function resetCleanTestStore() {
  erpStore.branches = [
    { id: 'br-a', name: 'Magic Phone', branchCode: '001', isActive: true } as any,
    { id: 'br-b', name: 'Blue Max', branchCode: '002', isActive: true } as any,
  ];
  erpStore.activeBranchId = 'br-a';
  erpStore.settings = {
    ...erpStore.settings,
    cardProcessingFeePercent: 2.5,
    cardServiceChargeEnabled: true,
    cardServiceChargeQar: 1,
    minProfitQar: 1,
  };
  erpStore.sales = [];
  erpStore.heldInvoices = [];
  erpStore.salesReturns = [];
  erpStore.purchases = [];
  erpStore.purchaseReturns = [];
  erpStore.serviceJobs = [];
  erpStore.cashbook = [];
  erpStore.dailyCashRecords = [];
  erpStore.parties = [];
  erpStore.partyTransactions = [];
  erpStore.stockBatches = [];
  erpStore.mobilePhones = [
    {
      id: 'mob-1',
      branchId: 'br-a',
      brand: 'Apple',
      model: 'iPhone 15',
      nameEn: 'Apple iPhone 15',
      imei1: '356000000000001',
      barcode: 'BC-MOB-1',
      purchasePrice: 300,
      sellingPrice: 500,
      status: 'in_stock',
      createdAt: '2026-12-01T06:00:00.000Z',
    } as any,
    {
      id: 'mob-2',
      branchId: 'br-a',
      brand: 'Samsung',
      model: 'Galaxy S24',
      nameEn: 'Samsung Galaxy S24',
      imei1: '356000000000002',
      barcode: 'BC-MOB-2',
      purchasePrice: 200,
      sellingPrice: 500,
      status: 'in_stock',
      createdAt: '2026-12-01T06:00:00.000Z',
    } as any,
    {
      id: 'mob-b1',
      branchId: 'br-b',
      brand: 'Xiaomi',
      model: 'Note 14',
      nameEn: 'Xiaomi Note 14',
      imei1: '356000000000003',
      barcode: 'BC-MOB-B1',
      purchasePrice: 250,
      sellingPrice: 400,
      status: 'in_stock',
      createdAt: '2026-12-01T06:00:00.000Z',
    } as any,
  ];
  erpStore.watches = [
    {
      id: 'wat-1',
      branchId: 'br-a',
      brand: 'Casio',
      model: 'G-Shock',
      nameEn: 'Casio G-Shock',
      barcode: 'BC-WAT-1',
      purchasePrice: 120,
      sellingPrice: 200,
      stock: 10,
      minStockAlert: 1,
      createdAt: '2026-12-01T06:00:00.000Z',
    } as any,
  ];
  erpStore.accessories = [
    {
      id: 'acc-chg-1',
      branchId: 'br-a',
      nameEn: 'Anker 65W Fast Charger',
      category: 'Charger / Cable',
      barcode: 'BC-CHG-1',
      purchasePrice: 40,
      sellingPrice: 100,
      stock: 10,
      minStockAlert: 1,
      createdAt: '2026-12-01T06:00:00.000Z',
    } as any,
    {
      id: 'acc-cov-1',
      branchId: 'br-a',
      nameEn: 'Silicone MagSafe Cover',
      category: 'Mobile Cover',
      barcode: 'BC-COV-1',
      purchasePrice: 30,
      sellingPrice: 100,
      stock: 10,
      minStockAlert: 1,
      createdAt: '2026-12-01T06:00:00.000Z',
    } as any,
  ];
  erpStore.noStockServices = [];
  erpStore.employees = [
    {
      id: 'emp-admin',
      name: 'Super Admin',
      role: 'super_admin',
      branchId: 'br-a',
      status: 'active',
      pin: '1234',
      password: 'admin',
      allowedModules: [],
      createdAt: '2026-12-01T00:00:00.000Z',
    } as any,
  ];
}

describe('MY ERP SHOP — ATM/Card Tips, Cash Closing, Print & Monthly Profit Update', () => {
  beforeEach(() => {
    resetCleanTestStore();
  });

  it('1, 4 & 5. Card payment WITHOUT Tips preserves 2.5% ATM deduction & 1 QAR Service Charge cleanly (500 -> 486.50 rounded to 487 via fee)', async () => {
    const calc = erpStore.calculateCardSettlement(500);
    expect(calc.cardGrossAmount).toBe(500);
    expect(calc.cardFeePercent).toBe(2.5);
    expect(calc.originalCardFeeAmount).toBe(12.5);
    expect(calc.cardFeeAmount).toBe(12); // 12.50 - 0.50 rounding adjustment
    expect(calc.cardServiceChargeAmount).toBe(1);
    expect(calc.cardTipsAmount).toBe(0);
    expect(calc.cardTotalDeduction).toBe(13);
    expect(calc.cardNetAmount).toBe(487);

    const inv = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-NOTIP-500',
        saleDate: '2026-12-06',
        saleTime: '10:00 AM',
        type: 'mobile',
        customerName: 'Walk-in Customer',
        items: [
          {
            itemId: 'mob-1',
            itemType: 'mobile',
            nameEn: 'Apple iPhone 15',
            imei1: '356000000000001',
            quantity: 1,
            unitPrice: 500,
            purchaseCost: 300,
            discount: 0,
            total: 500,
          },
        ],
        subtotal: 500,
        discount: 0,
        tax: 0,
        grandTotal: 500,
        paymentMethod: 'card',
        paidAmount: 500,
        balance: 0,
        status: 'posted',
        createdBy: 'Super Admin',
      } as any,
      'Super Admin',
      'super_admin'
    );

    expect(inv.cardGrossAmount).toBe(500);
    expect(inv.cardFeePercent).toBe(2.5);
    expect(inv.cardFeeAmount).toBe(12);
    expect(inv.cardServiceChargeAmount).toBe(1);
    expect(inv.cardTipsAmount).toBe(0);
    expect(inv.cardTipsRecipientName).toBeUndefined();
    expect(inv.cardNetAmount).toBe(487);
    expect(erpStore.getSaleNetRevenue(inv)).toBe(487);
    expect(erpStore.getSaleNetProfit(inv)).toBe(187); // 487 - 300.00
  });

  it('2 & 3. Card payment WITH 10 QAR Tips and varying Tips amounts computes exact Final Net = Gross - Adjusted 2.5% - 1 - Tips without double deduction', async () => {
    // 500 - 12.50 - 1.00 - 10.00 = 476.50 -> rounded to 477 QAR, adjusted fee = 12.00
    const inv10 = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-TIP10-500',
        saleDate: '2026-12-06',
        saleTime: '10:30 AM',
        type: 'mobile',
        customerName: 'Card Buyer',
        items: [
          {
            itemId: 'mob-1',
            itemType: 'mobile',
            nameEn: 'Apple iPhone 15',
            imei1: '356000000000001',
            quantity: 1,
            unitPrice: 500,
            purchaseCost: 300,
            discount: 0,
            total: 500,
          },
        ],
        subtotal: 500,
        discount: 0,
        tax: 0,
        grandTotal: 500,
        paymentMethod: 'card',
        paidAmount: 500,
        balance: 0,
        cardTipsAmount: 10,
        cardTipsRecipientType: 'driver',
        cardTipsRecipientName: 'Ali Driver',
        cardTipsPaymentDate: '2026-12-06',
        status: 'posted',
        createdBy: 'Super Admin',
      } as any,
      'Super Admin',
      'super_admin'
    );

    expect(inv10.cardGrossAmount).toBe(500);
    expect(inv10.cardFeeAmount).toBe(12);
    expect(inv10.cardServiceChargeAmount).toBe(1);
    expect(inv10.cardTipsAmount).toBe(10);
    expect(inv10.cardTipsRecipientType).toBe('driver');
    expect(inv10.cardTipsRecipientName).toBe('Ali Driver');
    expect(inv10.cardTipsPaymentDate).toBe('2026-12-06');
    expect(inv10.cardTotalDeduction).toBe(23);
    expect(inv10.cardNetAmount).toBe(477);
    expect(erpStore.getSaleCardNetAmount(inv10)).toBe(477);
    expect(erpStore.getSaleCardDeduction(inv10)).toBe(23);
    expect(erpStore.getSaleNetRevenue(inv10)).toBe(477);
    expect(erpStore.getSaleNetProfit(inv10)).toBe(177); // 477 - 300.00

    // Different Tips amount: 200 QAR Watch, 2.5% = 5.00, Service = 1.00, Tips = 7.50 (Staff) -> raw 186.50 -> rounded 187, fee = 4.50
    const inv75 = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-TIP75-200',
        saleDate: '2026-12-06',
        saleTime: '11:00 AM',
        type: 'watch',
        customerName: 'Watch Buyer',
        items: [
          {
            itemId: 'wat-1',
            itemType: 'watch',
            nameEn: 'Casio G-Shock',
            quantity: 1,
            unitPrice: 200,
            purchaseCost: 120,
            discount: 0,
            total: 200,
          },
        ],
        subtotal: 200,
        discount: 0,
        tax: 0,
        grandTotal: 200,
        paymentMethod: 'card',
        paidAmount: 200,
        balance: 0,
        cardTipsAmount: 7.5,
        cardTipsRecipientType: 'staff',
        cardTipsRecipientName: 'Ravi Staff',
        status: 'posted',
        createdBy: 'Super Admin',
      } as any,
      'Super Admin',
      'super_admin'
    );
    expect(inv75.cardFeeAmount).toBe(4.5);
    expect(inv75.cardServiceChargeAmount).toBe(1);
    expect(inv75.cardTipsAmount).toBe(7.5);
    expect(inv75.cardNetAmount).toBe(187);

    // Ensure NO separate cash_out expense entry was created for card tips (zero double-deduction)
    const cashOutEntries = erpStore.cashbook.filter((c) => c.type === 'cash_out');
    expect(cashOutEntries.length).toBe(0);
  });

  it('6. Customer Copy remains completely unchanged (NEVER shows Tips, Recipient Name, or internal ATM deductions) while Shop Copy shows exact breakdown', () => {
    const dual = buildEpsonTmU220DualCopyEscPosDocument(
      {
        shopNameEn: 'MY ERP SHOP',
        branchAddress: 'Doha, Qatar',
        branchPhone: '+974 5555 0001',
        documentTitleEn: 'CASH INVOICE',
        documentNumber: 'INV-TIP10-500',
        dateStr: '2026-12-06',
        partyLabel: 'Customer',
        partyName: 'Walk-in Customer',
        currency: 'QAR',
        items: [{ nameEn: 'Apple iPhone 15', quantity: 1, unitPrice: 500, total: 500 }],
        totalQty: 1,
        subTotal: 500,
        discount: 0,
        grandTotal: 500,
        paidAmount: 500,
        paymentMethod: 'card',
        copyLabel: 'CUSTOMER COPY',
        customerCardPayment: {
          cardSwiped: 500,
          cashPaid: 0,
          totalGiven: 500,
        },
        cardBreakdown: {
          gross: 500,
          feePct: 2.5,
          feeAmt: 12.5,
          serviceAmt: 1,
          tipsAmt: 10,
          tipsRecipient: 'Ali Driver',
          totalDeduction: 23.5,
          netReceived: 476.5,
        },
      },
      {
        shopNameEn: 'MY ERP SHOP',
        branchAddress: 'Doha, Qatar',
        branchPhone: '+974 5555 0001',
        documentTitleEn: 'CASH INVOICE',
        documentNumber: 'INV-TIP10-500',
        dateStr: '2026-12-06',
        partyLabel: 'Customer',
        partyName: 'Walk-in Customer',
        currency: 'QAR',
        items: [{ nameEn: 'Apple iPhone 15', quantity: 1, unitPrice: 500, total: 500 }],
        totalQty: 1,
        subTotal: 500,
        discount: 0,
        grandTotal: 500,
        paidAmount: 500,
        paymentMethod: 'card',
        copyLabel: 'SHOP COPY',
        cardBreakdown: {
          gross: 500,
          feePct: 2.5,
          feeAmt: 12.5,
          serviceAmt: 1,
          tipsAmt: 10,
          tipsRecipient: 'Ali Driver',
          totalDeduction: 23.5,
          netReceived: 476.5,
        },
      }
    );

    const joined = dual.textPreviewLines.join('\n');
    const [customerPart, shopPart] = joined.split(/^=+$/m);

    // Customer Copy MUST NOT show Tips, Recipient Name, 2.5% Deduction, Service Charge, or Net 476.50
    expect(customerPart).toContain('CUSTOMER COPY');
    expect(customerPart).toContain('500.00');
    expect(customerPart).not.toMatch(/tips/i);
    expect(customerPart).not.toContain('Ali Driver');
    expect(customerPart).not.toContain('12.50');
    expect(customerPart).not.toContain('Service Charge');
    expect(customerPart).not.toContain('476.50');

    // Shop Copy DOES show the internal settlement breakdown & exact 476.50
    expect(shopPart).toContain('SHOP COPY');
    expect(shopPart).toContain('12.50');
    expect(shopPart).toContain('1.00');
    expect(shopPart).toContain('Tips (Ali Driver)');
    expect(shopPart).toContain('10.00');
    expect(shopPart).toContain('476.50');
  });

  it('7 & 8. Daily Cash Closing totals, Product Category Wise Reporting, and Printed Report (Thermal + A4) match 100% identically', async () => {
    // 1. Mobile Sales (500 QAR, 10 QAR Tips -> Driver Ali) -> Net 476.50
    const sMob = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-CAT-MOB',
        saleDate: '2026-12-06',
        saleTime: '10:00 AM',
        type: 'mobile',
        customerName: 'Mobile Buyer',
        items: [
          {
            itemId: 'mob-1',
            itemType: 'mobile',
            nameEn: 'Apple iPhone 15',
            imei1: '356000000000001',
            quantity: 1,
            unitPrice: 500,
            purchaseCost: 300,
            discount: 0,
            total: 500,
          },
        ],
        subtotal: 500,
        discount: 0,
        tax: 0,
        grandTotal: 500,
        paymentMethod: 'card',
        paidAmount: 500,
        balance: 0,
        cardTipsAmount: 10,
        cardTipsRecipientType: 'driver',
        cardTipsRecipientName: 'Ali',
        status: 'posted',
        createdBy: 'Super Admin',
      } as any,
      'Super Admin',
      'super_admin'
    );
    sMob.createdAt = '2026-12-06T07:00:00.000Z';

    // 2. Charger Sales (100 QAR, 5 QAR Tips -> Staff Omar) -> Fee 2.50, Svc 1.00, Tips 5.00 -> Net 91.50
    const sChg = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-CAT-CHG',
        saleDate: '2026-12-06',
        saleTime: '11:00 AM',
        type: 'accessory',
        customerName: 'Charger Buyer',
        items: [
          {
            itemId: 'acc-chg-1',
            itemType: 'accessory',
            category: 'Charger / Cable',
            nameEn: 'Anker 65W Fast Charger',
            quantity: 1,
            unitPrice: 100,
            purchaseCost: 40,
            discount: 0,
            total: 100,
          },
        ],
        subtotal: 100,
        discount: 0,
        tax: 0,
        grandTotal: 100,
        paymentMethod: 'card',
        paidAmount: 100,
        balance: 0,
        cardTipsAmount: 5,
        cardTipsRecipientType: 'staff',
        cardTipsRecipientName: 'Omar',
        status: 'posted',
        createdBy: 'Super Admin',
      } as any,
      'Super Admin',
      'super_admin'
    );
    sChg.createdAt = '2026-12-06T08:00:00.000Z';

    // 3. Accessories Sales (100 QAR, 0 Tips) -> Fee 2.50, Svc 1.00, Tips 0 -> Net 96.50
    const sAcc = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-CAT-ACC',
        saleDate: '2026-12-06',
        saleTime: '12:00 PM',
        type: 'accessory',
        customerName: 'Cover Buyer',
        items: [
          {
            itemId: 'acc-cov-1',
            itemType: 'accessory',
            category: 'Mobile Cover',
            nameEn: 'Silicone MagSafe Cover',
            quantity: 1,
            unitPrice: 100,
            purchaseCost: 30,
            discount: 0,
            total: 100,
          },
        ],
        subtotal: 100,
        discount: 0,
        tax: 0,
        grandTotal: 100,
        paymentMethod: 'card',
        paidAmount: 100,
        balance: 0,
        cardTipsAmount: 0,
        status: 'posted',
        createdBy: 'Super Admin',
      } as any,
      'Super Admin',
      'super_admin'
    );
    sAcc.createdAt = '2026-12-06T09:00:00.000Z';

    const summary = erpStore.computeLiveCashSummary('2026-12-06', 0, 'br-a', '2026-12-06', 'all');
    // Daily Combined ATM totals (with whole-QAR half-up rounding absorbed in 2.5% fee):
    // 500 -> fee 12.00, net 477; 100 (tip 5) -> fee 2.00, net 92; 100 -> fee 2.00, net 97
    // Combined: Gross = 700, Adjusted Fee = 16.00, Service = 3.00, Tips = 15.00, Final Net = 666.00
    expect(summary.cardSalesTotal).toBe(700);
    expect(summary.cardFeeTotal).toBe(16);
    expect(summary.cardServiceChargeTotal).toBe(3);
    expect(summary.cardTipsTotal).toBe(15);
    expect(summary.cardSalesNet).toBe(666);

    // Tips Recipient Details
    expect(summary.cardTipsByRecipient).toHaveLength(2);
    expect(summary.cardTipsByRecipient.find((r) => r.recipientName === 'Ali')?.totalAmount).toBe(10);
    expect(summary.cardTipsByRecipient.find((r) => r.recipientName === 'Omar')?.totalAmount).toBe(5);

    // Product Category Wise Reporting (strictly separated, zero mixing/double counting)
    const mobCat = summary.cardByProductCategory.find((c) => c.categoryKey === 'mobile')!;
    const chgCat = summary.cardByProductCategory.find((c) => c.categoryKey === 'charger')!;
    const accCat = summary.cardByProductCategory.find((c) => c.categoryKey === 'accessories')!;
    expect(mobCat.grossAmount).toBe(500);
    expect(mobCat.tipsAmount).toBe(10);
    expect(mobCat.netAmount).toBe(477);
    expect(chgCat.grossAmount).toBe(100);
    expect(chgCat.tipsAmount).toBe(5);
    expect(chgCat.netAmount).toBe(92);
    expect(accCat.grossAmount).toBe(100);
    expect(accCat.tipsAmount).toBe(0);
    expect(accCat.netAmount).toBe(97);
    expect(
      summary.cardByProductCategory.reduce((s, c) => s + c.netAmount, 0)
    ).toBe(summary.cardSalesNet);

    // Cash Closing Print Payload matches screen 100% identically
    const payload = buildCashClosingPayloadFromContext({
      category: 'all',
      shiftSlot: 'full_day',
      branchId: 'br-a',
      date: '2026-12-06',
      fallbackOpeningCash: 0,
    });
    expect(payload.cardSalesTotal).toBe(700);
    expect(payload.cardFeeTotal).toBe(16);
    expect(payload.cardServiceChargeTotal).toBe(3);
    expect(payload.cardTipsTotal).toBe(15);
    expect(payload.cardSalesNet).toBe(666);

    // Thermal Slip HTML contains ATM / CARD PAYMENT SUMMARY, all 5 lines, and Tips Recipient Details
    const metrics = computeReceiptPrintMetrics(76);
    const thermal = buildThermalSlipHtmlAndCss(payload, '76mm', metrics);
    expect(thermal.bodyHtml).toContain('ATM / CARD PAYMENT SUMMARY');
    expect(thermal.bodyHtml).toContain('Total Gross Card Payment');
    expect(thermal.bodyHtml).toContain('700.00');
    expect(thermal.bodyHtml).toContain('Total ATM Deduction (2.5%)');
    expect(thermal.bodyHtml).toContain('16.00');
    expect(thermal.bodyHtml).toContain('Total Service Charge');
    expect(thermal.bodyHtml).toContain('3.00');
    expect(thermal.bodyHtml).toContain('Total Tips');
    expect(thermal.bodyHtml).toContain('15.00');
    expect(thermal.bodyHtml).toContain('Final Net Amount Received by Shop');
    expect(thermal.bodyHtml).toContain('666.00');
    expect(thermal.bodyHtml).toContain('Tips Given to Driver (Ali)');
    expect(thermal.bodyHtml).toContain('Tips Given to Staff (Omar)');

    // Dedicated A4 Sheet HTML matches screen and thermal 100% identically
    const a4 = buildDedicatedA4SheetHtmlAndCss(payload, 'A4');
    expect(a4.bodyHtml).toContain('ATM / CARD PAYMENT SUMMARY');
    expect(a4.bodyHtml).toContain('700.00');
    expect(a4.bodyHtml).toContain('16.00');
    expect(a4.bodyHtml).toContain('3.00');
    expect(a4.bodyHtml).toContain('15.00');
    expect(a4.bodyHtml).toContain('666.00');
    expect(a4.bodyHtml).toContain('Tips Given to Driver (Ali)');
    expect(a4.bodyHtml).toContain('Mobile Sales');
    expect(a4.bodyHtml).toContain('Charger Sales');
    expect(a4.bodyHtml).toContain('Accessories Sales');
  });

  it('9 & 10. Monthly Income and Monthly Profit include ONLY Final Net Received (476.50 ONLY — zero Gross/Tips/Fee double-counting)', async () => {
    const sale = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-MONTHLY-500',
        saleDate: '2026-12-06',
        saleTime: '10:30 AM',
        type: 'mobile',
        customerName: 'Monthly Buyer',
        items: [
          {
            itemId: 'mob-1',
            itemType: 'mobile',
            nameEn: 'Apple iPhone 15',
            imei1: '356000000000001',
            quantity: 1,
            unitPrice: 500,
            purchaseCost: 300,
            discount: 0,
            total: 500,
          },
        ],
        subtotal: 500,
        discount: 0,
        tax: 0,
        grandTotal: 500,
        paymentMethod: 'card',
        paidAmount: 500,
        balance: 0,
        cardTipsAmount: 10,
        cardTipsRecipientType: 'driver',
        cardTipsRecipientName: 'Driver Ali',
        status: 'posted',
        createdBy: 'Super Admin',
      } as any,
      'Super Admin',
      'super_admin'
    );
    sale.createdAt = '2026-12-06T08:00:00.000Z';

    // Add a regular cash operating expense (50 QAR rent) to verify existing profit formula works alongside net ATM
    erpStore.addCashbookEntry(
      {
        branchId: 'br-a',
        type: 'cash_out',
        category: 'rent',
        amount: 50,
        paymentMethod: 'cash',
        description: 'Monthly Rent Partial',
        date: '2026-12-06',
        createdBy: 'Super Admin',
      },
      'Super Admin',
      'super_admin'
    );

    const monthly = erpStore.getMonthlyFinancialSummary('2026-12', 'br-a');
    // Monthly Income MUST be 477 ONLY (NOT 500, NOT 487, NOT 977)
    expect(monthly.monthlyIncome).toBe(477);
    expect(monthly.salesNetRevenue).toBe(477);
    expect(monthly.totalCogs).toBe(300);
    // Gross Profit = 477 - 300 = 177
    expect(monthly.grossProfit).toBe(177);
    // Operating Expenses = 50 ONLY (Tips 10 is NOT deducted a second time!)
    expect(monthly.operatingExpenses).toBe(50);
    // Monthly Profit = 177 - 50 = 127
    expect(monthly.monthlyProfit).toBe(127);

    // Informational ATM breakdown stays separate
    expect(monthly.atmSummary.grossCardAmount).toBe(500);
    expect(monthly.atmSummary.atmDeduction).toBe(12);
    expect(monthly.atmSummary.serviceCharge).toBe(1);
    expect(monthly.atmSummary.totalTips).toBe(10);
    expect(monthly.atmSummary.finalNetReceived).toBe(477);

    // Two-Month comparison ALSO uses Final Net Received (477), never Gross 500
    const twoMonth = erpStore.getTwoMonthComparison('br-a');
    expect(twoMonth.currentTotal).toBe(477);
  });

  it('11. Strict Branch Isolation: Branch A and Branch B ATM payments, Tips, Cash Closing, and Monthly Profit never mix', async () => {
    const saleA = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-BRA-500',
        saleDate: '2026-12-06',
        saleTime: '10:00 AM',
        type: 'mobile',
        customerName: 'Branch A Buyer',
        items: [
          {
            itemId: 'mob-1',
            itemType: 'mobile',
            nameEn: 'Apple iPhone 15',
            imei1: '356000000000001',
            quantity: 1,
            unitPrice: 500,
            purchaseCost: 300,
            discount: 0,
            total: 500,
          },
        ],
        subtotal: 500,
        discount: 0,
        tax: 0,
        grandTotal: 500,
        paymentMethod: 'card',
        paidAmount: 500,
        balance: 0,
        cardTipsAmount: 10,
        cardTipsRecipientType: 'driver',
        cardTipsRecipientName: 'Driver A',
        status: 'posted',
        createdBy: 'Super Admin',
      } as any,
      'Super Admin',
      'super_admin'
    );
    saleA.createdAt = '2026-12-06T07:00:00.000Z';

    const saleB = await erpStore.postSalesInvoice(
      {
        branchId: 'br-b',
        invoiceNumber: 'INV-BRB-400',
        saleDate: '2026-12-06',
        saleTime: '11:00 AM',
        type: 'mobile',
        customerName: 'Branch B Buyer',
        items: [
          {
            itemId: 'mob-b1',
            itemType: 'mobile',
            nameEn: 'Xiaomi Note 14',
            imei1: '356000000000003',
            quantity: 1,
            unitPrice: 400,
            purchaseCost: 250,
            discount: 0,
            total: 400,
          },
        ],
        subtotal: 400,
        discount: 0,
        tax: 0,
        grandTotal: 400,
        paymentMethod: 'card',
        paidAmount: 400,
        balance: 0,
        cardTipsAmount: 5,
        cardTipsRecipientType: 'custom',
        cardTipsRecipientName: 'Custom Helper B',
        status: 'posted',
        createdBy: 'Super Admin',
      } as any,
      'Super Admin',
      'super_admin'
    );
    saleB.createdAt = '2026-12-06T08:00:00.000Z';

    // Branch A: 500 - 12.00 (adj fee) - 1 - 10 = 477
    const cashA = erpStore.computeLiveCashSummary('2026-12-06', 0, 'br-a', '2026-12-06', 'all');
    expect(cashA.cardSalesTotal).toBe(500);
    expect(cashA.cardTipsTotal).toBe(10);
    expect(cashA.cardSalesNet).toBe(477);
    expect(cashA.cardTipsDetails.map((t) => t.recipientName)).toEqual(['Driver A']);

    // Branch B: 400 - 10.00 - 1 - 5 = 384.00
    const cashB = erpStore.computeLiveCashSummary('2026-12-06', 0, 'br-b', '2026-12-06', 'all');
    expect(cashB.cardSalesTotal).toBe(400);
    expect(cashB.cardTipsTotal).toBe(5);
    expect(cashB.cardSalesNet).toBe(384);
    expect(cashB.cardTipsDetails.map((t) => t.recipientName)).toEqual(['Custom Helper B']);

    // Branch-isolated Monthly Income & Profit
    const monthA = erpStore.getMonthlyFinancialSummary('2026-12', 'br-a');
    const monthB = erpStore.getMonthlyFinancialSummary('2026-12', 'br-b');
    const monthAll = erpStore.getMonthlyFinancialSummary('2026-12', 'ALL');
    expect(monthA.monthlyIncome).toBe(477);
    expect(monthA.monthlyProfit).toBe(177);
    expect(monthB.monthlyIncome).toBe(384);
    expect(monthB.monthlyProfit).toBe(134);
    expect(monthAll.monthlyIncome).toBe(861);
    expect(monthAll.monthlyProfit).toBe(311);
  });

  it('12. Offline JSON round-trip sync preserves Tips without duplicate deductions & supports AR/HI/NE translations', async () => {
    const sale = await erpStore.postSalesInvoice(
      {
        branchId: 'br-a',
        invoiceNumber: 'INV-OFFLINE-500',
        saleDate: '2026-12-06',
        saleTime: '10:30 AM',
        type: 'mobile',
        customerName: 'Offline Card Buyer',
        items: [
          {
            itemId: 'mob-2',
            itemType: 'mobile',
            nameEn: 'Samsung Galaxy S24',
            imei1: '356000000000002',
            quantity: 1,
            unitPrice: 500,
            purchaseCost: 200,
            discount: 0,
            total: 500,
          },
        ],
        subtotal: 500,
        discount: 0,
        tax: 0,
        grandTotal: 500,
        paymentMethod: 'card',
        paidAmount: 500,
        balance: 0,
        cardTipsAmount: 10,
        cardTipsRecipientType: 'other_person',
        cardTipsRecipientName: 'Courier Hasan',
        status: 'posted',
        createdBy: 'Super Admin',
      } as any,
      'Super Admin',
      'super_admin'
    );

    // Simulate offline persistence JSON round-trip (IndexedDB / Firestore sync)
    const syncedCopy = JSON.parse(JSON.stringify(sale));
    erpStore.sales = [syncedCopy];

    const bd = erpStore.getSaleCardBreakdown(syncedCopy);
    expect(bd.cardGrossAmount).toBe(500);
    expect(bd.cardFeeAmount).toBe(12);
    expect(bd.cardServiceChargeAmount).toBe(1);
    expect(bd.cardTipsAmount).toBe(10);
    expect(bd.cardTipsRecipientName).toBe('Courier Hasan');
    expect(bd.cardTotalDeduction).toBe(23);
    expect(bd.cardNetAmount).toBe(477);
    expect(erpStore.getSaleNetRevenue(syncedCopy)).toBe(477);
    expect(erpStore.getSaleNetProfit(syncedCopy)).toBe(277);

    // Verify Arabic, Hindi, and Nepali UI translations exist for all new ATM/Tips phrases
    for (const phrase of [
      'TOTAL ATM PAYMENT',
      'Gross Card Amount',
      'ATM Deduction',
      'Service Charge',
      'Total Tips',
      'FINAL NET AMOUNT',
      'Card Tips (Optional)',
      'Tips Recipient Details',
    ]) {
      expect(UI_PHRASES.ar[phrase]).toBeTruthy();
      expect(UI_PHRASES.hi[phrase]).toBeTruthy();
      expect(UI_PHRASES.ne[phrase]).toBeTruthy();
    }
  });
});
