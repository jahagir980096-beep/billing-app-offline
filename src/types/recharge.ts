export type RechargeCommissionType = 'percentage' | 'fixed_margin';

export type RechargePaymentMethod = 'cash' | 'card' | 'bank_transfer' | 'credit';

export type RechargeOperatorPreset = 'vodafone' | 'ooredoo' | 'paythem' | 'custom';

export interface RechargeOperator {
  id: string;
  branchId: string;
  branchName?: string;
  operatorName: string;
  presetKey?: RechargeOperatorPreset;
  openingBalance: number;
  currentBalance: number;
  commissionType: RechargeCommissionType;
  /** For 'percentage': e.g. 2 means 2% profit on recharge amount. For 'fixed_margin': fixed QAR profit per 100 QAR or per transaction unit if costRate is used. */
  commissionRate: number;
  /** Optional purchase cost rate per 100 QAR (e.g. 98 means 2 QAR margin per 100 QAR face value) */
  costRate?: number;
  isActive: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface RechargeCustomColumn {
  key: string;
  label: string;
  type: 'text' | 'number';
  required: boolean;
  visible: boolean;
  order: number;
}

export interface RechargeColumnConfig {
  branchId: string;
  columns: RechargeCustomColumn[];
  updatedAt: string;
  updatedBy: string;
}

export interface RechargeTransaction {
  id: string;
  idempotencyKey: string;
  receiptNumber: string;
  branchId: string;
  branchName: string;
  operatorId: string;
  operatorName: string;
  /** Original transaction calendar date YYYY-MM-DD (never overwritten on month close) */
  date: string;
  /** Original transaction month YYYY-MM */
  monthKey: string;
  /** ISO timestamp captured when saved */
  timestamp: string;
  customerName?: string;
  customerMobile?: string;
  /** Face value deducted from machine balance (QAR) */
  rechargeAmount: number;
  /** Cash/card/bank/credit collected or billed from customer (QAR) */
  customerPaid: number;
  /** Actual net commission/margin earned (QAR) — strictly separated from sales volume */
  profit: number;
  paymentMethod: RechargePaymentMethod;
  balanceBefore: number;
  balanceAfter: number;
  employeeId: string;
  employeeName: string;
  customFields: Record<string, string | number>;
  notes?: string;
  isEdited?: boolean;
  editedAt?: string;
  editedBy?: string;
  editReason?: string;
  verifiedAdminId?: string;
  verifiedAdminRole?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RechargeBalanceTopup {
  id: string;
  idempotencyKey: string;
  branchId: string;
  branchName: string;
  operatorId: string;
  operatorName: string;
  date: string;
  monthKey: string;
  timestamp: string;
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceNo?: string;
  notes?: string;
  createdById: string;
  createdByName: string;
  createdAt: string;
}

export interface RechargeDailyLedger {
  id: string;
  branchId: string;
  operatorId: string;
  operatorName: string;
  date: string;
  monthKey: string;
  openingBalance: number;
  moneyAdded: number;
  totalRecharge: number;
  totalCollected: number;
  commissionProfit: number;
  closingBalance: number;
  transactionCount: number;
  updatedAt: string;
}

export interface RechargeMonthClosingOperatorSummary {
  operatorId: string;
  operatorName: string;
  openingBalance: number;
  moneyAdded: number;
  totalRecharge: number;
  totalCollected: number;
  cashCollected?: number;
  totalProfit: number;
  closingBalance: number;
  transactionCount: number;
}

export interface RechargeDailyOperatorRolloverSummary {
  operatorId: string;
  operatorName: string;
  targetDate: string;
  priorDate?: string;
  priorClosingBalance: number;
  openingBalance: number;
  moneyAdded: number;
  totalRecharge: number;
  totalCollected: number;
  cashShouldHave: number;
  nonCashCollected: number;
  totalProfit: number;
  closingBalance: number;
  transactionCount: number;
}

export type RechargeRegisterParentOperator = 'ooredoo' | 'vodafone' | 'paythem' | 'custom';

export type RechargeRegisterOperatorKey = string;

export interface RechargeRegisterLineConfig {
  id: string;
  branchId: string;
  branchName?: string;
  operatorKey: RechargeRegisterOperatorKey;
  parentOperator: RechargeRegisterParentOperator;
  label: string;
  shortCode: string;
  sortOrder: number;
  isActive: boolean;
  isDefault?: boolean;
  createdAt?: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface RechargeRegisterEntry {
  id: string;
  branchId: string;
  branchName: string;
  date: string;
  monthKey: string;
  operatorKey: RechargeRegisterOperatorKey;
  operatorName: string;
  prevMachineBalance: number;
  prevCashBalance: number;
  machineBalance: number;
  cashBalance: number;
  profit: number;
  finalBalance: number;
  notes?: string;
  createdById: string;
  createdByUsername: string;
  createdByName: string;
  createdAt: string;
  updatedById: string;
  updatedByUsername: string;
  updatedByName: string;
  updatedAt: string;
  isEdited?: boolean;
  editCount?: number;
  lastEditReason?: string;
}

export interface RechargeDailyProfitTransferItem {
  date: string;
  totalRechargeSales: number;
  totalRechargeProfit: number;
  transactionCount: number;
  cashbookEntryId: string;
  machineBalance?: number;
  cashBalance?: number;
  finalBalance?: number;
  ooredooProfit?: number;
  vodafoneProfit?: number;
  paythemProfit?: number;
  /** Per-line daily profit breakdown across all default + Admin-added dynamic operator lines */
  operatorProfits?: Record<string, number>;
}

export interface RechargeMonthClosingHistoryEntry {
  invoiceNumber: string;
  closedAt: string;
  closedByUserName: string;
  closedByRole: 'Admin' | 'Salesman';
  totalRechargeSales: number;
  totalMonthlyProfit: number;
  totalClosingBalance: number;
  totalTransactions: number;
  unlockedAt?: string;
  unlockedByUserName?: string;
  unlockReason?: string;
}

export interface RechargeDayClosing {
  id: string;
  branchId: string;
  branchName: string;
  date: string;
  monthKey: string;
  status: 'CLOSED' | 'UNLOCKED';
  isLocked: boolean;
  closedByUserId: string;
  closedByUserName: string;
  closedByRole: 'Admin' | 'Salesman';
  closedAt: string;
  operatorSummaries: RechargeDailyOperatorRolloverSummary[];
  totalOpeningBalance: number;
  totalMoneyAdded: number;
  totalRechargeSales: number;
  totalCashShouldHave: number;
  totalProfit: number;
  totalClosingBalance: number;
  totalTransactions: number;
  unlockedByUserId?: string;
  unlockedByUserName?: string;
  unlockedAt?: string;
  unlockReason?: string;
  verifiedAdminId?: string;
  verifiedAdminRole?: string;
  updatedAt: string;
}

export interface RechargeMonthClosing {
  id: string;
  branchId: string;
  branchName: string;
  monthKey: string;
  invoiceNumber: string;
  status: 'CLOSED' | 'UNLOCKED';
  isLocked: boolean;
  closedByUserId: string;
  closedByUserName: string;
  closedByRole: 'Admin' | 'Salesman';
  closedAt: string;
  closingDate: string;
  operatorSummaries: RechargeMonthClosingOperatorSummary[];
  totalOpeningBalance: number;
  totalMoneyAdded: number;
  totalRechargeSales: number;
  totalCollected: number;
  totalMonthlyProfit: number;
  totalClosingBalance: number;
  totalTransactions: number;
  /** Deterministic idempotent posting reference for Daily Sales summary */
  dailyPostId: string;
  /** Deterministic idempotent posting reference for Daily Cash Closing / Cashbook */
  cashPostId: string;
  postedToDailySales: boolean;
  postedToDailyCash: boolean;
  /** Original-date per-day profit transfer breakdown posted atomically on month close */
  dailyBreakdown?: RechargeDailyProfitTransferItem[];
  /** Deterministic Cashbook document IDs created for each original transaction date */
  postedDailyEntryIds?: string[];
  transferStatus?: 'PENDING_INVOICE' | 'TRANSFERRED' | 'REVERSED';
  invoiceSavedAt?: string;
  invoiceSavedByUserId?: string;
  invoiceSavedByUserName?: string;
  invoiceNotes?: string;
  /** Preserved history of prior invoices if Admin ever reopens and re-closes the month */
  invoiceHistory?: RechargeMonthClosingHistoryEntry[];
  unlockedByUserId?: string;
  unlockedByUserName?: string;
  unlockedAt?: string;
  unlockReason?: string;
  verifiedAdminId?: string;
  verifiedAdminRole?: string;
  updatedAt: string;
}

export type RechargeAuditActionType =
  | 'OPERATOR_CREATED'
  | 'OPERATOR_UPDATED'
  | 'OPERATOR_TOGGLED'
  | 'REGISTER_LINE_CREATED'
  | 'REGISTER_LINE_UPDATED'
  | 'REGISTER_LINE_TOGGLED'
  | 'TOPUP_ADDED'
  | 'TX_CREATED'
  | 'TX_EDITED'
  | 'COLUMN_CONFIG_UPDATED'
  | 'DAY_CLOSED'
  | 'DAY_UNLOCKED'
  | 'MONTH_CLOSED'
  | 'MONTH_INVOICE_POSTED'
  | 'MONTH_UNLOCKED';

export interface RechargeAuditLog {
  id: string;
  branchId: string;
  actionType: RechargeAuditActionType;
  targetId: string;
  monthKey?: string;
  performedById: string;
  performedByUsername?: string;
  performedByName: string;
  performedByRole: string;
  reason?: string;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  summary: string;
  timestamp: string;
}
