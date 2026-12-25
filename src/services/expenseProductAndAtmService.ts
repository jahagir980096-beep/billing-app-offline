import type {
  AtmCardTransaction,
  ExpenseOutRecord,
  ExpenseProductStockItem,
  WatchItem,
} from '../types/erp';

const EXPENSE_PRODUCTS_KEY = 'my_shop_erp_expense_products_v1';
const EXPENSE_OUT_KEY = 'my_shop_erp_expense_out_v1';
const ATM_TX_KEY = 'my_shop_erp_atm_transactions_v1';
const ATM_BALANCES_KEY = 'my_shop_erp_atm_branch_balances_v1';

export interface BranchAtmLedgerState {
  atmBalance: number;
  cashDrawerAdjustment: number;
}

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Non-blocking storage fallback
  }
}

function genId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

class ExpenseProductAndAtmService {
  expenseProducts: ExpenseProductStockItem[] = [];
  expenseOutRecords: ExpenseOutRecord[] = [];
  atmTransactions: AtmCardTransaction[] = [];
  branchAtmLedger: Record<string, BranchAtmLedgerState> = {};
  private listeners = new Set<() => void>();

  constructor() {
    this.hydrate();
  }

  hydrate(): void {
    this.expenseProducts = safeReadJson<ExpenseProductStockItem[]>(EXPENSE_PRODUCTS_KEY, []);
    this.expenseOutRecords = safeReadJson<ExpenseOutRecord[]>(EXPENSE_OUT_KEY, []);
    this.atmTransactions = safeReadJson<AtmCardTransaction[]>(ATM_TX_KEY, []);
    this.branchAtmLedger = safeReadJson<Record<string, BranchAtmLedgerState>>(ATM_BALANCES_KEY, {});
  }

  private persist(): void {
    safeWriteJson(EXPENSE_PRODUCTS_KEY, this.expenseProducts);
    safeWriteJson(EXPENSE_OUT_KEY, this.expenseOutRecords);
    safeWriteJson(ATM_TX_KEY, this.atmTransactions);
    safeWriteJson(ATM_BALANCES_KEY, this.branchAtmLedger);
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore listener errors
      }
    });
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  resetForTests(): void {
    this.expenseProducts = [];
    this.expenseOutRecords = [];
    this.atmTransactions = [];
    this.branchAtmLedger = {};
    this.persist();
  }

  // =========================================================================
  // PART 8: EXPENSE PRODUCT PURCHASE, STOCK & EXPENSE OUT
  // =========================================================================

  listExpenseProducts(branchId?: string): ExpenseProductStockItem[] {
    return this.expenseProducts.filter(
      (item) => !item.isDeleted && (!branchId || branchId === 'ALL' || item.branchId === branchId)
    );
  }

  listExpenseOutRecords(branchId?: string): ExpenseOutRecord[] {
    return this.expenseOutRecords.filter(
      (rec) => !branchId || branchId === 'ALL' || rec.branchId === branchId
    );
  }

  recordExpenseProductPurchase(params: {
    branchId: string;
    productName: string;
    itemCode?: string;
    barcode?: string;
    purchaseQuantity: number;
    purchasePrice: number;
    purchaseDate: string;
    supplier: string;
    invoiceReference: string;
    createdBy: string;
    sourceStockModule?: 'mobile' | 'watch' | 'accessory';
    sourceStockItemId?: string;
  }): ExpenseProductStockItem {
    const productName = (params.productName || '').trim();
    if (!productName) throw new Error('Expense product name is required.');
    const qty = round2(params.purchaseQuantity);
    const price = round2(params.purchasePrice);
    if (qty <= 0) throw new Error('Purchase quantity must be greater than 0.');
    if (price < 0) throw new Error('Purchase price cannot be negative.');
    if (!params.branchId || params.branchId === 'ALL') {
      throw new Error('A specific branch is required for Expense Product purchase.');
    }

    const now = new Date().toISOString();
    const cleanItemCode = (params.itemCode || '').trim();
    const cleanBarcode = (params.barcode || '').trim();
    const item: ExpenseProductStockItem = {
      id: genId('EXP-PROD'),
      branchId: params.branchId,
      productName,
      itemCode: cleanItemCode || undefined,
      barcode: cleanBarcode || undefined,
      purchaseQuantity: qty,
      purchasePrice: price,
      totalCost: round2(qty * price),
      availableQuantity: qty,
      purchaseDate: params.purchaseDate || now.slice(0, 10),
      supplier: (params.supplier || 'Walk-in Supplier').trim(),
      invoiceReference: (params.invoiceReference || '').trim(),
      expenseStatus: 'in_stock',
      sourceStockModule: params.sourceStockModule,
      sourceStockItemId: params.sourceStockItemId,
      createdAt: now,
      updatedAt: now,
      createdBy: params.createdBy || 'System',
    };
    this.expenseProducts = [item, ...this.expenseProducts];
    this.persist();
    return item;
  }

  issueExpenseOut(params: {
    expenseProductId: string;
    quantityOut: number;
    date?: string;
    remarks?: string;
    issuedBy: string;
    expenseEntryId?: string;
  }): ExpenseOutRecord {
    const item = this.expenseProducts.find((p) => p.id === params.expenseProductId && !p.isDeleted);
    if (!item) throw new Error('Expense product not found.');

    const qtyOut = round2(params.quantityOut);
    if (qtyOut <= 0) throw new Error('Expense Out quantity must be greater than 0.');
    if (qtyOut > item.availableQuantity) {
      throw new Error(
        `Cannot issue ${qtyOut}. Only ${item.availableQuantity} available in Expense Product stock.`
      );
    }

    const now = new Date().toISOString();
    const outDate = params.date || now.slice(0, 10);
    const record: ExpenseOutRecord = {
      id: genId('EXP-OUT'),
      branchId: item.branchId,
      expenseProductId: item.id,
      productName: item.productName,
      itemCode: item.itemCode,
      barcode: item.barcode,
      invoiceReference: item.invoiceReference || undefined,
      quantityOut: qtyOut,
      unitCost: item.purchasePrice,
      totalCost: round2(qtyOut * item.purchasePrice),
      date: outDate,
      remarks: (params.remarks || '').trim(),
      issuedBy: params.issuedBy || 'System',
      status: 'active',
      expenseEntryId: params.expenseEntryId,
      createdAt: now,
    };

    item.availableQuantity = round2(item.availableQuantity - qtyOut);
    item.expenseStatus =
      item.availableQuantity <= 0
        ? 'consumed'
        : item.availableQuantity < item.purchaseQuantity
        ? 'partially_used'
        : 'in_stock';
    item.lastExpenseOutDate = outDate;
    item.lastExpenseOutInvoice = record.id;
    item.updatedAt = now;

    this.expenseOutRecords = [record, ...this.expenseOutRecords];
    this.persist();
    return record;
  }

  cancelExpenseOut(expenseOutId: string, cancelledBy: string): ExpenseOutRecord {
    const rec = this.expenseOutRecords.find((r) => r.id === expenseOutId);
    if (!rec) throw new Error('Expense Out record not found.');
    if (rec.status === 'cancelled') {
      throw new Error('Expense Out transaction is already cancelled.');
    }

    const now = new Date().toISOString();
    rec.status = 'cancelled';
    rec.cancelledAt = now;
    rec.cancelledBy = cancelledBy || 'System';

    const item = this.expenseProducts.find((p) => p.id === rec.expenseProductId);
    if (item) {
      item.availableQuantity = round2(Math.min(item.purchaseQuantity, item.availableQuantity + rec.quantityOut));
      item.expenseStatus =
        item.availableQuantity <= 0
          ? 'consumed'
          : item.availableQuantity < item.purchaseQuantity
          ? 'partially_used'
          : 'in_stock';
      const remainingActive = this.expenseOutRecords.find(
        (r) => r.expenseProductId === item.id && r.status === 'active'
      );
      item.lastExpenseOutDate = remainingActive?.date;
      item.lastExpenseOutInvoice = remainingActive?.id;
      item.updatedAt = now;
    }

    this.persist();
    return rec;
  }

  updateExpenseProduct(
    expenseProductId: string,
    updates: {
      productName?: string;
      itemCode?: string;
      barcode?: string;
      purchaseQuantity?: number;
      purchasePrice?: number;
      supplier?: string;
      invoiceReference?: string;
      updatedBy?: string;
    }
  ): ExpenseProductStockItem {
    const item = this.expenseProducts.find((p) => p.id === expenseProductId && !p.isDeleted);
    if (!item) throw new Error('Expense product not found.');

    const usedQty = round2(Math.max(0, item.purchaseQuantity - item.availableQuantity));
    const nextQty =
      updates.purchaseQuantity !== undefined ? round2(updates.purchaseQuantity) : item.purchaseQuantity;
    const nextPrice =
      updates.purchasePrice !== undefined ? round2(updates.purchasePrice) : item.purchasePrice;
    const nextName =
      updates.productName !== undefined ? updates.productName.trim() : item.productName;

    if (!nextName) throw new Error('Product name is required.');
    if (nextQty <= 0) throw new Error('Purchase quantity must be greater than 0.');
    if (nextQty < usedQty) {
      throw new Error(`Purchase quantity (${nextQty}) cannot be less than already issued quantity (${usedQty}).`);
    }
    if (nextPrice < 0) throw new Error('Purchase price cannot be negative.');

    item.productName = nextName;
    if (updates.itemCode !== undefined) {
      item.itemCode = updates.itemCode.trim() || undefined;
    }
    if (updates.barcode !== undefined) {
      item.barcode = updates.barcode.trim() || undefined;
    }
    item.purchaseQuantity = nextQty;
    item.purchasePrice = nextPrice;
    item.totalCost = round2(nextQty * nextPrice);
    item.availableQuantity = round2(nextQty - usedQty);
    item.supplier = updates.supplier !== undefined ? updates.supplier.trim() || 'Walk-in Supplier' : item.supplier;
    item.invoiceReference =
      updates.invoiceReference !== undefined ? updates.invoiceReference.trim() : item.invoiceReference;
    item.expenseStatus =
      item.availableQuantity <= 0
        ? 'consumed'
        : item.availableQuantity < item.purchaseQuantity
        ? 'partially_used'
        : 'in_stock';
    item.updatedAt = new Date().toISOString();
    this.persist();
    return item;
  }

  deleteExpenseProduct(id: string): void {
    const item = this.expenseProducts.find((p) => p.id === id);
    if (!item) throw new Error('Expense product not found.');
    item.isDeleted = true;
    item.updatedAt = new Date().toISOString();
    this.persist();
  }

  updateExpenseOut(
    expenseOutId: string,
    updates: {
      quantityOut?: number;
      remarks?: string;
      updatedBy?: string;
    }
  ): ExpenseOutRecord {
    const rec = this.expenseOutRecords.find((r) => r.id === expenseOutId);
    if (!rec) throw new Error('Expense Out record not found.');
    if (rec.status === 'cancelled') {
      throw new Error('Cannot edit a cancelled Expense Out record.');
    }
    const item = this.expenseProducts.find((p) => p.id === rec.expenseProductId);
    if (!item) throw new Error('Linked Expense Product not found.');

    const nextQty = updates.quantityOut !== undefined ? round2(updates.quantityOut) : rec.quantityOut;
    if (nextQty <= 0) throw new Error('Expense Out quantity must be greater than 0.');

    const maxAvailable = round2(item.availableQuantity + rec.quantityOut);
    if (nextQty > maxAvailable) {
      throw new Error(`Cannot issue ${nextQty}. Only ${maxAvailable} available in Expense Product stock.`);
    }

    const now = new Date().toISOString();
    item.availableQuantity = round2(maxAvailable - nextQty);
    item.expenseStatus =
      item.availableQuantity <= 0
        ? 'consumed'
        : item.availableQuantity < item.purchaseQuantity
        ? 'partially_used'
        : 'in_stock';
    item.updatedAt = now;

    rec.quantityOut = nextQty;
    rec.totalCost = round2(nextQty * rec.unitCost);
    if (updates.remarks !== undefined) rec.remarks = updates.remarks.trim();
    this.persist();
    return rec;
  }

  // =========================================================================
  // PART 11 & 12: ATM CARD CASH CLOSE & ATM CARD CASH RECEIVE
  // =========================================================================

  getBranchAtmLedger(branchId: string): BranchAtmLedgerState {
    if (!this.branchAtmLedger[branchId]) {
      this.branchAtmLedger[branchId] = { atmBalance: 0, cashDrawerAdjustment: 0 };
    }
    return this.branchAtmLedger[branchId];
  }

  setBranchAtmBalance(branchId: string, atmBalance: number): BranchAtmLedgerState {
    if (!branchId || branchId === 'ALL') throw new Error('Valid branchId is required.');
    const state = this.getBranchAtmLedger(branchId);
    state.atmBalance = round2(Math.max(0, atmBalance));
    this.persist();
    return { ...state };
  }

  listAtmTransactions(branchId?: string): AtmCardTransaction[] {
    return this.atmTransactions.filter(
      (tx) =>
        !branchId ||
        branchId === 'ALL' ||
        tx.branchId === branchId ||
        tx.sendingBranchId === branchId ||
        tx.receivingBranchId === branchId
    );
  }

  /**
   * ATM CARD CASH CLOSE:
   * - Reduces Branch ATM Balance by `amount`
   * - Adds `amount` to the SAME Branch's Cash Drawer
   * - Marked `excludedFromCashClosing: true` so it is NEVER double-counted in Cash Closing or Profit.
   */
  processAtmCardCashClose(params: {
    branchId: string;
    amount: number;
    atmCardReference?: string;
    paymentDate?: string;
    description?: string;
    authorizedBy: string;
    currentAtmBalanceOverride?: number;
    currentCashDrawerOverride?: number;
  }): AtmCardTransaction {
    if (!params.branchId || params.branchId === 'ALL') {
      throw new Error('Specific branch is required for ATM Card Cash Close.');
    }
    const amount = round2(params.amount);
    if (amount <= 0) throw new Error('ATM Close amount must be greater than 0.');

    const ledger = this.getBranchAtmLedger(params.branchId);
    if (typeof params.currentAtmBalanceOverride === 'number' && ledger.atmBalance === 0 && params.currentAtmBalanceOverride > 0) {
      ledger.atmBalance = round2(params.currentAtmBalanceOverride);
    }
    const atmBefore = round2(ledger.atmBalance);
    if (amount > atmBefore) {
      throw new Error(`ATM Close amount (${amount}) exceeds available branch ATM Balance (${atmBefore}).`);
    }

    const cashBefore = round2(
      typeof params.currentCashDrawerOverride === 'number'
        ? params.currentCashDrawerOverride
        : ledger.cashDrawerAdjustment
    );

    // Atomic balance update
    const atmAfter = round2(atmBefore - amount);
    const cashAfter = round2(cashBefore + amount);
    ledger.atmBalance = atmAfter;
    ledger.cashDrawerAdjustment = round2(ledger.cashDrawerAdjustment + amount);

    const now = new Date().toISOString();
    const tx: AtmCardTransaction = {
      id: genId('ATM-CLS'),
      type: 'atm_cash_close',
      branchId: params.branchId,
      atmCardReference: (params.atmCardReference || '').trim(),
      billAmount: amount,
      receivedAmount: amount,
      pendingAmountAfter: atmAfter,
      paymentDate: params.paymentDate || now.slice(0, 10),
      description: (params.description || 'ATM Card Cash Close to Branch Cash Drawer').trim(),
      atmBalanceBefore: atmBefore,
      atmBalanceAfter: atmAfter,
      cashDrawerBefore: cashBefore,
      cashDrawerAfter: cashAfter,
      receivedBy: params.authorizedBy || 'Admin',
      authorizedBy: params.authorizedBy || 'Admin',
      status: 'completed',
      excludedFromCashClosing: true,
      createdAt: now,
    };

    this.atmTransactions = [tx, ...this.atmTransactions];
    this.persist();
    return tx;
  }

  /**
   * ATM CARD CASH RECEIVE (Cross-Branch):
   * - Sending Branch: Cash Drawer -= receivedAmount, ATM Balance += receivedAmount
   * - Receiving Branch: ATM Balance -= receivedAmount, Cash Drawer += receivedAmount
   * - Prevents duplicate bill receive and supports partial receive safely.
   */
  processAtmCardCashReceive(params: {
    sendingBranchId: string;
    receivingBranchId: string;
    atmCardReference?: string;
    billNumber: string;
    billAmount: number;
    receivedAmount: number;
    paymentDate?: string;
    description?: string;
    receivedBy: string;
    authorizedBy: string;
  }): AtmCardTransaction {
    if (!params.sendingBranchId || !params.receivingBranchId) {
      throw new Error('Both Sending Branch and Receiving Branch are required.');
    }
    if (params.sendingBranchId === params.receivingBranchId) {
      throw new Error('Sending Branch and Receiving Branch must be different.');
    }
    const billNumber = (params.billNumber || '').trim();
    if (!billNumber) throw new Error('Bill Number / Invoice Number is required.');

    const billAmount = round2(params.billAmount);
    const receivedAmount = round2(params.receivedAmount);
    if (billAmount <= 0) throw new Error('Bill Amount must be greater than 0.');
    if (receivedAmount <= 0) throw new Error('Received Amount must be greater than 0.');
    if (receivedAmount > billAmount) {
      throw new Error('Received Amount cannot exceed Bill Amount.');
    }

    // Duplicate bill / partial receive protection
    const existingForBill = this.atmTransactions.filter(
      (t) =>
        t.type === 'atm_cash_receive' &&
        t.status === 'completed' &&
        (t.billNumber || '').trim().toLowerCase() === billNumber.toLowerCase()
    );
    const alreadyReceived = round2(existingForBill.reduce((sum, t) => sum + t.receivedAmount, 0));
    if (alreadyReceived >= billAmount) {
      throw new Error(`Bill #${billNumber} has already been fully received (${alreadyReceived} QAR). Duplicate receive blocked.`);
    }
    if (round2(alreadyReceived + receivedAmount) > billAmount) {
      const remaining = round2(billAmount - alreadyReceived);
      throw new Error(
        `Bill #${billNumber} only has ${remaining} QAR pending (already received ${alreadyReceived} QAR).`
      );
    }

    const sendingLedger = this.getBranchAtmLedger(params.sendingBranchId);
    const receivingLedger = this.getBranchAtmLedger(params.receivingBranchId);

    const sendingCashBefore = round2(sendingLedger.cashDrawerAdjustment);
    const sendingAtmBefore = round2(sendingLedger.atmBalance);
    const receivingAtmBefore = round2(receivingLedger.atmBalance);
    const receivingCashBefore = round2(receivingLedger.cashDrawerAdjustment);

    // Atomic dual-branch update
    sendingLedger.cashDrawerAdjustment = round2(sendingCashBefore - receivedAmount);
    sendingLedger.atmBalance = round2(sendingAtmBefore + receivedAmount);
    receivingLedger.atmBalance = round2(receivingAtmBefore - receivedAmount);
    receivingLedger.cashDrawerAdjustment = round2(receivingCashBefore + receivedAmount);

    const now = new Date().toISOString();
    const pendingAfter = round2(billAmount - (alreadyReceived + receivedAmount));

    const tx: AtmCardTransaction = {
      id: genId('ATM-RCV'),
      type: 'atm_cash_receive',
      branchId: params.receivingBranchId,
      sendingBranchId: params.sendingBranchId,
      receivingBranchId: params.receivingBranchId,
      atmCardReference: (params.atmCardReference || '').trim(),
      billNumber,
      billAmount,
      receivedAmount,
      pendingAmountAfter: pendingAfter,
      paymentDate: params.paymentDate || now.slice(0, 10),
      description: (params.description || '').trim(),
      atmBalanceBefore: receivingAtmBefore,
      atmBalanceAfter: receivingLedger.atmBalance,
      cashDrawerBefore: receivingCashBefore,
      cashDrawerAfter: receivingLedger.cashDrawerAdjustment,
      sendingAtmBalanceBefore: sendingAtmBefore,
      sendingAtmBalanceAfter: sendingLedger.atmBalance,
      sendingCashDrawerBefore: sendingCashBefore,
      sendingCashDrawerAfter: sendingLedger.cashDrawerAdjustment,
      receivedBy: params.receivedBy || 'Staff',
      authorizedBy: params.authorizedBy || 'Admin',
      status: 'completed',
      excludedFromCashClosing: true,
      createdAt: now,
    };

    this.atmTransactions = [tx, ...this.atmTransactions];
    this.persist();
    return tx;
  }

  /**
   * Atomically cancels & reverses an ATM Card Cash Close or Cash Receive transaction.
   */
  cancelAtmCardTransaction(txId: string, cancelledBy: string): AtmCardTransaction {
    const tx = this.atmTransactions.find((t) => t.id === txId);
    if (!tx) throw new Error('ATM transaction not found.');
    if (tx.status === 'cancelled') throw new Error('ATM transaction is already cancelled.');

    if (tx.type === 'atm_cash_close') {
      const ledger = this.getBranchAtmLedger(tx.branchId);
      ledger.atmBalance = round2(ledger.atmBalance + tx.receivedAmount);
      ledger.cashDrawerAdjustment = round2(ledger.cashDrawerAdjustment - tx.receivedAmount);
    } else if (tx.type === 'atm_cash_receive' && tx.sendingBranchId && tx.receivingBranchId) {
      const sendingLedger = this.getBranchAtmLedger(tx.sendingBranchId);
      const receivingLedger = this.getBranchAtmLedger(tx.receivingBranchId);
      // Reverse Sending Branch
      sendingLedger.cashDrawerAdjustment = round2(sendingLedger.cashDrawerAdjustment + tx.receivedAmount);
      sendingLedger.atmBalance = round2(sendingLedger.atmBalance - tx.receivedAmount);
      // Reverse Receiving Branch
      receivingLedger.atmBalance = round2(receivingLedger.atmBalance + tx.receivedAmount);
      receivingLedger.cashDrawerAdjustment = round2(receivingLedger.cashDrawerAdjustment - tx.receivedAmount);
    }

    tx.status = 'cancelled';
    tx.cancelledAt = new Date().toISOString();
    tx.cancelledBy = cancelledBy || 'Admin';
    this.persist();
    return tx;
  }

  /**
   * Builds a clean Thermal Print Slip HTML for ATM Card Cash Close / Cash Receive.
   */
  buildAtmSlipHtml(tx: AtmCardTransaction, getBranchName: (id?: string) => string): string {
    const shopName = getBranchName(tx.branchId);
    const typeLabel = tx.type === 'atm_cash_close' ? 'ATM CARD CASH CLOSE' : 'ATM CARD CASH RECEIVE';
    const sendingLabel = tx.sendingBranchId ? getBranchName(tx.sendingBranchId) : '-';
    const receivingLabel = tx.receivingBranchId ? getBranchName(tx.receivingBranchId) : shopName;
    return `<!doctype html><html><head><meta charset="utf-8"><title>${typeLabel} - ${tx.id}</title>
<style>
  body { font-family: Arial, Helvetica, sans-serif; width: 76mm; margin: 0 auto; padding: 8px; font-size: 11px; color: #000; }
  h2 { text-align: center; margin: 0 0 4px; font-size: 13px; }
  .sub { text-align: center; font-size: 11px; margin-bottom: 8px; font-weight: bold; }
  .line { border-top: 1px dashed #000; margin: 6px 0; }
  .row { display: flex; justify-content: space-between; margin: 2px 0; }
  .sig { margin-top: 18px; border-top: 1px solid #000; padding-top: 4px; text-align: center; }
</style></head><body>
  <h2>${shopName}</h2>
  <div class="sub">${typeLabel}</div>
  <div class="line"></div>
  <div class="row"><span>Transaction ID:</span><strong>${tx.id}</strong></div>
  <div class="row"><span>Date &amp; Time:</span><span>${tx.paymentDate} ${tx.createdAt.slice(11, 19)}</span></div>
  <div class="row"><span>Sending Branch:</span><span>${sendingLabel}</span></div>
  <div class="row"><span>Receiving Branch:</span><span>${receivingLabel}</span></div>
  <div class="row"><span>Bill Number:</span><span>${tx.billNumber || '-'}</span></div>
  <div class="line"></div>
  <div class="row"><span>Bill Amount:</span><strong>QAR ${tx.billAmount.toFixed(2)}</strong></div>
  <div class="row"><span>Received Amount:</span><strong>QAR ${tx.receivedAmount.toFixed(2)}</strong></div>
  <div class="line"></div>
  <div class="row"><span>ATM Balance Before:</span><span>QAR ${tx.atmBalanceBefore.toFixed(2)}</span></div>
  <div class="row"><span>ATM Balance After:</span><strong>QAR ${tx.atmBalanceAfter.toFixed(2)}</strong></div>
  <div class="row"><span>Cash Drawer Before:</span><span>QAR ${tx.cashDrawerBefore.toFixed(2)}</span></div>
  <div class="row"><span>Cash Drawer After:</span><strong>QAR ${tx.cashDrawerAfter.toFixed(2)}</strong></div>
  <div class="line"></div>
  <div class="row"><span>Received By:</span><span>${tx.receivedBy}</span></div>
  <div class="row"><span>Authorized By:</span><span>${tx.authorizedBy}</span></div>
  <div class="sig">Signature</div>
</body></html>`;
  }

  exportSnapshot(): {
    expenseProducts: ExpenseProductStockItem[];
    expenseOutRecords: ExpenseOutRecord[];
    atmTransactions: AtmCardTransaction[];
    branchAtmLedger: Record<string, BranchAtmLedgerState>;
  } {
    return {
      expenseProducts: [...this.expenseProducts],
      expenseOutRecords: [...this.expenseOutRecords],
      atmTransactions: [...this.atmTransactions],
      branchAtmLedger: { ...this.branchAtmLedger },
    };
  }

  restoreSnapshot(
    incoming: {
      expenseProducts?: ExpenseProductStockItem[];
      expenseOutRecords?: ExpenseOutRecord[];
      atmTransactions?: AtmCardTransaction[];
      branchAtmLedger?: Record<string, BranchAtmLedgerState>;
    },
    options?: {
      lockedBranch?: string | null;
      resolveBranchId?: (id: string) => string;
      replace?: boolean;
    }
  ): number {
    const lockedBranch = options?.lockedBranch || null;
    const resolveBr = options?.resolveBranchId || ((id: string) => id);
    const replace = Boolean(options?.replace && !lockedBranch);
    let restored = 0;

    const mergeArr = <T extends { id: string; branchId?: string }>(
      current: T[],
      next?: T[]
    ): T[] => {
      if (!Array.isArray(next)) return current;
      if (next.length === 0) return replace ? [] : current;
      const map = replace ? new Map<string, T>() : new Map(current.map((x) => [x.id, x]));
      for (const item of next) {
        if (!item || !item.id) continue;
        if (lockedBranch) {
          const itemBr = item.branchId;
          if (!itemBr || resolveBr(itemBr) !== lockedBranch) continue;
        }
        map.set(item.id, item);
        restored += 1;
      }
      return Array.from(map.values());
    };

    this.expenseProducts = mergeArr(this.expenseProducts, incoming.expenseProducts);
    this.expenseOutRecords = mergeArr(this.expenseOutRecords, incoming.expenseOutRecords);
    this.atmTransactions = mergeArr(this.atmTransactions, incoming.atmTransactions);

    if (incoming.branchAtmLedger && typeof incoming.branchAtmLedger === 'object') {
      const nextLedger: Record<string, BranchAtmLedgerState> = replace ? {} : { ...this.branchAtmLedger };
      for (const [brId, state] of Object.entries(incoming.branchAtmLedger)) {
        if (!brId || !state) continue;
        if (lockedBranch && resolveBr(brId) !== lockedBranch) continue;
        nextLedger[brId] = state;
        restored += 1;
      }
      this.branchAtmLedger = nextLedger;
    }

    this.persist();
    return restored;
  }
}

/**
 * PART 9: Safe Watch Barcode Reconciliation
 * Identifies any duplicate watch barcodes within the same branch without deleting valid stock records.
 */
export function findDuplicateWatchBarcodes(watches: WatchItem[]): {
  barcode: string;
  branchId: string;
  watchIds: string[];
}[] {
  const byKey = new Map<string, { barcode: string; branchId: string; watchIds: string[] }>();
  for (const w of watches) {
    if (w.isDeleted || !w.barcode) continue;
    const norm = w.barcode.trim().toLowerCase();
    if (!norm) continue;
    const key = `${w.branchId || 'br-main'}::${norm}`;
    const existing = byKey.get(key);
    if (existing) {
      existing.watchIds.push(w.id);
    } else {
      byKey.set(key, { barcode: w.barcode.trim(), branchId: w.branchId || 'br-main', watchIds: [w.id] });
    }
  }
  return Array.from(byKey.values()).filter((entry) => entry.watchIds.length > 1);
}

/**
 * Safely deduplicates watches sharing the exact same barcode within a branch:
 * keeps ONE canonical watch record (merging stock), and soft-deletes the extra duplicate(s).
 */
export function deduplicateWatchesKeepOne(watches: WatchItem[]): {
  keptCount: number;
  removedIds: string[];
} {
  const seen = new Map<string, WatchItem>();
  const removedIds: string[] = [];
  for (const w of watches) {
    if (w.isDeleted || !w.barcode) continue;
    const norm = w.barcode.trim().toLowerCase();
    if (!norm) continue;
    const key = `${w.branchId || 'br-main'}::${norm}`;
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, w);
    } else {
      existing.stock = Math.max(0, Number(existing.stock || 0)) + Math.max(0, Number(w.stock || 0));
      w.isDeleted = true;
      w.stock = 0;
      removedIds.push(w.id);
    }
  }
  return { keptCount: seen.size, removedIds };
}

export const expenseProductAndAtmService = new ExpenseProductAndAtmService();
