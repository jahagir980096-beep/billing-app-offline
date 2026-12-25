export type CurrencyCode = 'QAR' | 'NPR' | 'INR';

export type Language = 'ar' | 'en' | 'ne' | 'hi';
export type PrintingLanguage = 'ar' | 'ne' | 'hi' | 'none';

export type ModuleId =
  // 28 Exact Sidebar Modules
  | 'dashboard'
  | 'sales_billing'
  | 'mobile_accessories'
  | 'watch_module'
  | 'mobile_service'
  | 'mobile_repairing'
  | 'purchase_management'
  | 'purchase_returns'
  | 'sales_returns'
  | 'inventory'
  | 'customers'
  | 'suppliers'
  | 'customer_dues'
  | 'supplier_payments'
  | 'driver_collection'
  | 'cashbook'
  | 'daily_cash'
  | 'recharge_management'
  | 'shop_money_access'
  | 'warranty_diary'
  | 'expenses'
  | 'employees'
  | 'salary_advance'
  | 'branch_management'
  | 'reports'
  | 'stock_history'
  | 'role_management'
  | 'settings'
  | 'audit_logs'
  | 'backup_restore'
  | 'about_me'
  // Legacy & direct section route aliases preserved for seamless navigation
  | 'invoice'
  | 'mobile_phones'
  | 'mobile_purchase'
  | 'mobile_sales'
  | 'repair_service'
  | 'service_management'
  | 'watches'
  | 'watch_purchase'
  | 'watch_sales'
  | 'sales_reports'
  | 'profit_reports'
  | 'barcode_mgmt'
  | 'stock_adjustments'
  | 'sales_return'
  | 'warranty_management'
  | 'warranty_collection'
  | 'no_stock_service'
  | 'item_profiles'
  | 'party_statement'
  | 'stock_checking'
  | 'supervisor_portal'
  | 'driver_portal'
  | 'software_updates';

export type UserRole =
  | 'super_admin'
  | 'owner' // alias mapped to super_admin rights
  | 'branch_admin'
  | 'branch_manager'
  | 'supervisor' // Strictly Read-Only across entire ERP
  | 'accountant'
  | 'salesman'
  | 'purchase_staff'
  | 'storekeeper'
  | 'technician'
  | 'driver'
  | 'manager' // legacy alias
  | 'cashier'; // legacy alias

export type ThemeMode = 'dark' | 'light' | 'system';

export type ErpShortcutActionId =
  | 'save'
  | 'completeSale'
  | 'newEntry'
  | 'globalSearch'
  | 'exportReport'
  | 'saveAndNew'
  | 'goBack'
  | 'closeOrCancel'
  | 'printCurrent'
  | 'duplicateDraft'
  | 'shortcutsHelp';

export interface KeyboardShortcutsConfig {
  enabled: boolean;
  bindings: Partial<Record<ErpShortcutActionId, string>>;
}

export interface UserAppearancePreferences {
  themeMode: ThemeMode;
  sidebarAppearance: 'default' | 'compact' | 'expanded';
  dashboardLayout: 'standard' | 'compact' | 'executive';
  fontSize: 'sm' | 'md' | 'lg';
  tableDensity: 'compact' | 'comfortable';
  uiLanguage?: Language;
  uiAnimations?: 'smooth' | 'off';
  liquidGlassEffect?: 'on' | 'reduced' | 'off';
  keyboardShortcuts?: KeyboardShortcutsConfig;
}

export interface AuthenticatedSession {
  userId: string;
  role: UserRole;
  branchId: string;
  loginFlow: 'admin' | 'staff' | 'supervisor' | 'driver';
  loggedInAt: string;
  expiresAt: number;
  rememberMe?: boolean;
  sessionVersion?: number;
}

export type EpsonTmU220PaperWidthMm = 57.5 | 69.5 | 76;
export type EpsonTmU220HardwareFont = 'FONT_A' | 'FONT_B'; // FONT_A = 9x9 dots, FONT_B = 7x9 dots
export type EpsonTmU220ArabicCodePage = 'PC864' | 'WPC1256' | 'GRAPHICS_FALLBACK';

export interface EpsonTmU220HardwareConfig {
  paperWidthMm: EpsonTmU220PaperWidthMm; // 57.5mm, 69.5mm, 76mm (default 76mm)
  hardwareFont: EpsonTmU220HardwareFont; // FONT_A (9x9) or FONT_B (7x9)
  fontSizePx: number; // 11-20px (default 14px)
  boldEnabled: boolean; // ESC E n
  doubleWidth: boolean; // ESC ! / GS !
  doubleHeight: boolean; // ESC ! / GS !
  lineSpacingMm: number; // default 4.23mm (1/6 inch via ESC 2, or ESC 3 n)
  characterSpacingDots: number; // ESC SP n (0-8 dots)
  marginTopMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  textAlignment: 'left' | 'center' | 'right'; // ESC a n
  paperFeedLines: number; // ESC d n (default 4)
  autoCut: boolean; // GS V 66 n (for TM-U220A/B)
  bilingualArabicEnglish: boolean;
  arabicCodePage: EpsonTmU220ArabicCodePage;
  headerSpacingMm: number;
  footerText: string;
  connectionMode: 'browser_driver' | 'webusb' | 'webserial' | 'local_bridge' | 'lan_tcp' | 'wifi_tcp';
  localBridgeUrl?: string;
  ipAddress?: string;
  port?: number;
  silentPrint?: boolean;
}

export interface BranchPrinterConfig {
  defaultPaperSize: 'A4' | 'HALF_A4' | '76mm' | '80mm' | '58mm';
  a4Template: 'classic_burgundy' | 'modern';
  thermalEnabled: boolean;
  thermalModel: string; // e.g. Epson TM-U220 / Epson POS 76mm / 58mm
  thermalWidthMm: 58 | 76 | 80;
  thermalContentWidthMm?: number; // Custom printable body width in mm (e.g. 54mm for 58mm roll)
  thermalPageHeightMm?: number; // 0 = continuous auto roll height
  thermalItemRowsLimit?: number; // Optional max lines/rows per page block
  thermalLineSpacing?: number; // e.g. 1.2 - 1.7
  boldThermalText?: boolean; // High contrast crisp ink for 58mm/76mm printers
  fontSizePx?: number; // Default 14px (adjustable 11px-20px)
  bilingualArabicEnglish?: boolean; // Arabic + English display toggle
  headerSpacingMm?: number; // Header spacing in mm
  footerText?: string; // Custom receipt/bill footer text
  connectionType: 'browser_driver' | 'usb' | 'network' | 'bluetooth' | 'lan_tcp' | 'wifi_tcp';
  printerName?: string;
  ipAddress?: string;
  port?: number;
  silentPrint?: boolean;
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  fontSizePt: number;
  alignment: 'left' | 'center' | 'right';
  autoCut?: boolean;
  showQrCode?: boolean;
  epsonTmU220?: EpsonTmU220HardwareConfig;
}

export interface BranchBarcodePrinterConfig {
  model: string; // Default: Zebra GC420t
  printerName?: string;
  connectionType?: 'browser_driver' | 'webusb' | 'webserial' | 'network_bridge' | 'lan_tcp' | 'wifi_tcp';
  ipAddress?: string;
  port?: number;
  silentPrint?: boolean;
  labelMode?: 'preset' | 'custom';
  labelWidthMm: number; // Default: 52
  labelHeightMm: number; // Default: 25
  gapMm: number; // Default: 2
  printMethod?: 'DIRECT_THERMAL' | 'THERMAL_TRANSFER'; // Default: DIRECT_THERMAL
  mediaType?: 'GAP_NOTCH' | 'BLACK_MARK' | 'CONTINUOUS'; // Default: GAP_NOTCH (Label with Gaps)
  tearDivisionMode?: 'NONE' | 'TEAR_OFF' | 'PEEL_OFF' | 'CUTTER'; // Default: NONE
  gapMarkHeight?: number; // Default: 0.12
  cutterMode?: 'NEVER' | 'AFTER_EACH_LABEL' | 'AFTER_BATCH'; // Default: NEVER
  offsetXmm: number; // Horizontal calibration
  offsetYmm: number; // Vertical calibration
  alignment: 'left' | 'center' | 'right';
  printDensity: number; // 1-15
  barcodeScale: number; // e.g. 1.0 - 1.8
  barcodeHeightPx?: number; // e.g. 22 - 48 px
  fontSizePt: number; // e.g. 7 - 12
  showProductName?: boolean;
  showRamStorage: boolean;
  showStorage?: boolean;
  showItemCode: boolean;
  showBarcodePrice: boolean;
  showPriceCode: boolean;
  paperWidth?: string;
}

export interface Branch {
  id: string;
  branchCode: string; // Unique Branch ID e.g. BR-001
  barcodePrefix?: string; // Permanent unique branch barcode prefix (e.g. '11', '12', '15')
  barcodeStartNumber?: string; // Optional custom starting barcode serial (e.g. '15000001', '500001')
  shopName?: string; // Branch-specific Shop Name displayed on bills, barcodes & header
  shopNameAr?: string; // Optional Arabic shop name for bilingual receipts
  logoUrl?: string; // Branch-specific Shop Logo (strictly isolated per branch; never replaces Software Logo)
  name: string;
  address: string;
  addressAr?: string; // Auto-translated / editable Arabic address for bilingual bills
  warehouseLocation?: string;
  taxGstNumber?: string;
  phone: string;
  email: string;
  managerName: string;
  username: string;
  passwordHash: string; // Hashed password (never plain text)
  pinHash?: string; // Deprecated legacy field — PIN system removed
  permissions: ModuleId[];
  printerConfig?: BranchPrinterConfig;
  barcodePrinterConfig?: BranchBarcodePrinterConfig;
  isActive: boolean;
  status?: 'active' | 'inactive';
  approvalStatus?: 'pending_approval' | 'approved' | 'rejected';
  approvedBy?: string;
  approvedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  createdBy?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  updatedAt?: string;
  lastActiveAt?: string;
  createdAt: string;
}

export interface BarcodeRegistryEntry {
  id: string; // canonical barcode string (docId === barcode)
  barcode: string;
  branchId: string;
  module: 'mobile' | 'watch' | 'accessory' | 'service';
  itemId: string;
  productIdentity: string;
  createdAt?: string;
  updatedAt?: string;
}

export type BranchAccessMode = 'single' | 'multiple' | 'all';

export interface DriverPermissions {
  collectCash: boolean;
  submitHandover: boolean;
  viewAllAssignedBranches: boolean;
  viewReports: boolean;
  printReceipts: boolean;
}

export interface SupervisorPermissions {
  viewAllBranches: boolean;
  viewBranchCollections: boolean;
  receiveDriverCash: boolean;
  verifyCashCollections: boolean;
  approveCashSubmissions: boolean;
  approveDailyClosing?: boolean;
  manageStoreAccounts?: boolean;
  recordStorePayments?: boolean;
  recordStorePurchases?: boolean;
  manageSettlements?: boolean;
  viewBranchStock?: boolean;
  editBranchStock?: boolean;
  printVouchers?: boolean;
  receiveWarrantyItems: boolean;
  manageWarrantyTransfers: boolean;
  viewCollectionHistory: boolean;
}

export interface StockCheckActionPermissions {
  save: boolean;
  saveDraft: boolean;
  submitForApproval: boolean;
  approve: boolean;
  reject: boolean;
  cancel: boolean;
  edit: boolean;
  viewHistory: boolean;
}

export interface ShopMoneyAccessActionPermissions {
  view: boolean;
  create: boolean;
  edit: boolean;
  adjust: boolean;
  print: boolean;
}

export type ShopMoneyAccessSettlementStatus = 'PENDING' | 'ADJUSTED';

export interface ShopMoneyAccessRecord {
  id: string;
  branchId: string;
  branchName: string;
  invoiceNumber: string;
  date: string; // YYYY-MM-DD
  amount: number; // QAR
  receivedBy: string;
  note: string;
  settlementStatus: ShopMoneyAccessSettlementStatus;
  adjustmentReference: string;
  adjustmentDate: string;
  adjustedBy: string;
  createdBy: string;
  editedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ShopMoneyAccessBranchSummary {
  branchId: string;
  branchName: string;
  totalShopMoneyAccess: number;
  pendingAmount: number;
  adjustedAmount: number;
  todayTotal: number;
  thisMonthTotal: number;
  totalRecords: number;
  pendingCount: number;
  adjustedCount: number;
}

export interface EmployeeUser {
  id: string;
  employeeCode?: string;
  username?: string;
  uid?: string;
  branchId: string;
  branchAccessMode?: BranchAccessMode;
  authorizedBranchIds?: string[];
  name: string;
  email?: string;
  role: UserRole;
  position?: string;
  pin?: string; // Deprecated legacy field — PIN system removed
  pinHash?: string; // Deprecated legacy field — PIN system removed
  passwordHash?: string;
  allowedModules: ModuleId[];
  supervisorPermissions?: SupervisorPermissions;
  driverPermissions?: DriverPermissions;
  stockCheckPermissions?: StockCheckActionPermissions;
  shopMoneyAccessPermissions?: ShopMoneyAccessActionPermissions;
  preferredLanguage?: Language;
  status: 'active' | 'inactive';
  approvalStatus?: 'pending_approval' | 'approved' | 'rejected';
  approvedBy?: string;
  approvedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  createdBy?: string;
  phone?: string;
  joiningDate?: string;
  idNumber?: string;
  idExpiryDate?: string;
  monthlySalary?: number;
  maxAdvanceLimit?: number;
  canEditSellingPrice?: boolean;
  canEditCostPrice?: boolean;
  canViewCostPrice?: boolean;
  canViewSellingPrice?: boolean;
  canViewPricePoints?: boolean;
  canViewProfit?: boolean;
  customRoleId?: string;
  customRoleName?: string;
  preferences?: UserAppearancePreferences;
  sessionVersion?: number;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  archivedUsername?: string;
  archivedEmail?: string;
  updatedAt?: string;
  createdAt: string;
}

export interface CustomRoleModulePermission {
  view: boolean;
  add: boolean;
  edit: boolean;
  delete: boolean;
  approve: boolean;
  print: boolean;
}

export interface CustomRole {
  id: string;
  name: string;
  description?: string;
  isActive: boolean;
  modules: Partial<Record<ModuleId, CustomRoleModulePermission>>;
  canViewCost: boolean;
  canViewSellingPrice: boolean;
  canViewPricePoints?: boolean;
  canViewProfit: boolean;
  createdAt: string;
  updatedAt?: string;
  createdBy: string;
}

export interface CurrencyRates {
  QAR: number; // Base = 1
  NPR: number; // e.g. 36.5
  INR: number; // e.g. 22.8
}

export type SettingsSectionId =
  | 'general'
  | 'company_profile'
  | 'branch_settings'
  | 'user_role'
  | 'password_pin'
  | 'price_code'
  | 'barcode'
  | 'product'
  | 'purchase'
  | 'sales_billing'
  | 'profit_loss'
  | 'currency'
  | 'language'
  | 'invoice_printing'
  | 'thermal_printer'
  | 'appearance'
  | 'notification'
  | 'stock'
  | 'return'
  | 'cash_payment'
  | 'recharge_lines'
  | 'staff_salary'
  | 'backup_restore'
  | 'data_migration'
  | 'security'
  | 'audit_logs'
  | 'desktop_updates';

export interface ShopSettings {
  /** Shutdown / Restart buttons for non-admin staff (on unless explicitly false) */
  powerButtonsEnabled?: boolean;
  shopNameEn: string;
  shopNameAr?: string;
  companyName?: string;
  phone: string;
  shopPhone?: string;
  email: string;
  addressEn: string;
  // Store & Supervisor Portal Profile (Main Store / Voucher Branding)
  supervisorStoreNameEn?: string;
  supervisorStoreNameAr?: string;
  supervisorStoreSubtitleEn?: string;
  supervisorStoreSubtitleAr?: string;
  supervisorStoreDivisionEn?: string;
  supervisorStoreDivisionAr?: string;
  supervisorStorePhone?: string;
  supervisorBillAddress?: string;
  supervisorStoreCrNumber?: string;
  supervisorStoreLogoUrl?: string;
  supervisorDefaultName?: string;
  shopAddress?: string;
  crNumber: string; // Commercial Registration
  vatNumber?: string;
  taxRatePercent: number;
  currency: CurrencyCode;
  exchangeRates: CurrencyRates;
  uiLanguage?: Language;
  secondaryPrintLang: PrintingLanguage;
  invoicePrefix: string;
  invoiceNumberFormat: string;
  thermalPrinterWidth: '80mm' | '76mm' | '58mm';
  thermalPrintingEnabled?: boolean;
  a4Template?: 'classic_burgundy' | 'modern';
  printerConfig?: BranchPrinterConfig;
  barcodePrinterConfig?: BranchBarcodePrinterConfig;
  a4FooterNote?: string;
  termsEn: string;
  // Owner Information
  ownerName: string;
  ownerContact: string;
  logoUrl?: string;
  // Enterprise Controls
  mobileSalesEnabled: boolean;
  watchSalesEnabled: boolean;
  serviceSalesEnabled: boolean;
  globalSalesEnabled: boolean;
  dailyCashManagementEnforced: boolean;
  hideProfitFromStaff: boolean; // Owner Profit Block
  totalSaleProfitVisible?: boolean; // Global Monthly / Total Sale Profit ON/OFF synced across devices
  minProfitQar: number; // Minimum profit protection (default QAR 1)
  cardProcessingFeePercent?: number; // ATM / Card machine fee % (default 2.5)
  cardServiceChargeEnabled?: boolean; // Optional QAR 1 additional card service charge
  cardServiceChargeQar?: number; // Default 1 QAR
  costCodeCipher: string; // Legacy 10-char cipher preserved for compatibility
  customExpenseCategories: string[];
  sessionTimeoutMinutes: number;
  // Central Settings Extensions
  timeZone?: string;
  dateFormat?: string;
  defaultThemeMode?: ThemeMode;
  soundAlertsEnabled?: boolean;
  // 6. Price Code & Price Point Settings (0-9 -> letters/numbers/words configurable by Admin)
  priceCodeMapping: Record<string, string>;
  previousPriceCodeMappings?: Record<string, string>[];
  autoGeneratePriceCode: boolean;
  priceCodeEnabled: boolean;
  priceCodeShowOnBarcode: boolean;
  salesmanPricePointEnabled?: boolean; // Controls whether Salesman can view encoded Price Points without exposing cost/profit
  pricePointAccessRoles?: UserRole[];
  // 7. Barcode Settings
  autoGenerateBarcode: boolean;
  barcodePrefix: string;
  barcodeDefaultSize: '40mm' | '50mm' | '52x25' | '58mm';
  barcodeFormat: 'CODE128' | 'EAN13';
  barcodeShowCompanyName: boolean;
  barcodeShowSecondaryName: boolean;
  barcodeShowPriceCode: boolean;
  // 8. Product, Centralized IMEI & Mobile Color Settings
  imeiTrackingEnabled?: boolean;
  singleImeiMode?: boolean;
  requireMandatoryImeiOnSale?: boolean;
  enableImeiCategories: TransactionType[];
  imeiModelOverrides?: Record<string, boolean>;
  mobileColorEnabled?: boolean;
  mobileColors?: string[];
  customBrands?: string[];
  accessorySubCategories?: string[];
  defaultWarrantyPeriod: string;
  requireCategoryOnPurchase: boolean;
  // 9. Purchase Settings
  requireSupplierBillNumber: boolean;
  allowInlineNewSupplier: boolean;
  autoUpdateSellingPriceOnPurchase: boolean;
  purchaseTableVisibleRows?: number; // Default 5 visible rows with internal scrolling
  // 10. Sales & Billing Settings
  vatEnabled?: boolean;
  discountEnabled?: boolean;
  allowManualSellingPrice: boolean;
  fixedSellingPriceEnabled?: boolean;
  allowBelowCostWithAdminPin: boolean;
  allowWalkInCustomer: boolean;
  defaultReceiptCopies: number;
  posTableVisibleRows?: number; // Default 5 visible rows with internal scrolling
  cardPaymentEnabled?: boolean; // Enables ATM/Card & Split Card across Admin & Salesman portals
  // 17. Notification Settings
  notifyLowStock: boolean;
  notifyIdExpiry: boolean;
  notifyCashShortage: boolean;
  // 18. Stock Settings
  lowStockThresholdDefault: number;
  blockNegativeStock: boolean;
  // Warranty Collection Access Toggle (Super Admin controls Salesman access)
  salesmanWarrantyCollectionEnabled?: boolean;
  // 19. Return Settings
  allowSalesReturns: boolean;
  allowPurchaseReturns: boolean;
  returnWindowDays: number;
  // 20. Cash & Payment Settings
  requireOpeningCash: boolean;
  allowSplitPayments: boolean;
  allowCreditSales: boolean;
  // 21. Staff & Salary Settings
  defaultWorkingDaysPerMonth: number;
  autoDeductAdvanceInSalary: boolean;
  maxDefaultAdvanceLimit: number;
  // 23. Security Settings
  requirePinForSensitiveActions: boolean; // Kept as legacy flag name mapped to Password Confirmation
  lockoutAttempts: number;
  lockoutDurationSeconds: number;
  enforceBranchPasswordForStaff: boolean;
  hideCostGlobally?: boolean;
  hideSellingPriceGlobally?: boolean;
  hideSellingPriceFromStaff?: boolean;
  // 25. Cloud Backup & Recovery Metadata
  autoDailyBackupEnabled?: boolean;
  autoWeeklyBackupEnabled?: boolean;
  lastBackupAt?: string;
  lastBackupStatus?: 'completed' | 'failed';
  lastBackupType?: 'daily' | 'weekly' | 'manual' | 'pre_restore';
  lastFailedBackupAt?: string;
  lastFailedBackupError?: string;
  lastRestoreAt?: string;
  adminBackupEmail?: string;
  googleDriveConnected?: boolean;
  googleDriveFolderId?: string;
  googleDriveFolderName?: string;
  googleDriveLastBackupAt?: string;
  googleDriveLastVerifiedFileId?: string;
  lastDriveBackupAt?: string;
  lastDriveFileId?: string;
  lastDriveFileName?: string;
  barcodePasswordHash?: string;
  autoWeeklySupplierVoucherEnabled?: boolean;
  supervisorCanConfirmDriverCollection?: boolean;
  adminOnlyManualVoucher?: boolean;
  // WhatsApp & Online Sync Settings & Super Admin Recovery
  defaultWhatsappCountryCode?: string;
  strictOnlineSync?: boolean;
  recoveryCodeHash?: string;
  recoveryEmail?: string;
  // Permanent Admin-Managed Google Cloud Connection (across all authorized devices)
  adminCloudConnected?: boolean;
  adminCloudEmail?: string;
  adminCloudConnectedAt?: string;
  adminCloudConnectedBy?: string;
  adminCloudLastSyncAt?: string;
  adminCloudRevokedNotice?: string;
  stockValuationMode?: 'fifo' | 'manual';
}

export type CashClosingStatus = 'matched' | 'shortage' | 'excess' | 'pending';
export type CashClosingCategory = 'all' | 'mobile' | 'watch' | 'repairing';
export type CashCollectorRole = 'admin' | 'supervisor' | 'driver' | 'shift_in_charge';
export type ShiftSlot = 'shift_1' | 'shift_2' | 'full_day';

export type CardTipRecipientType = 'driver' | 'staff' | 'other_person' | 'custom';
export type CardTipProductCategory = 'mobile' | 'watch' | 'accessories' | 'charger' | 'other';

export interface CardTipSummaryItem {
  invoiceId: string;
  invoiceNumber: string;
  paymentDate: string;
  branchId: string;
  recipientType: CardTipRecipientType;
  recipientTypeLabel: string;
  recipientName: string;
  amount: number;
  productCategory: CardTipProductCategory;
  productCategoryLabel: string;
}

export interface CardTipRecipientAggregate {
  recipientType: CardTipRecipientType;
  recipientTypeLabel: string;
  recipientName: string;
  totalAmount: number;
  count: number;
}

export interface CardProductCategorySummaryItem {
  categoryKey: CardTipProductCategory;
  categoryLabel: string;
  grossAmount: number;
  feeAmount: number;
  serviceChargeAmount: number;
  tipsAmount: number;
  manualAdjustmentAmount: number;
  netAmount: number;
  invoiceCount: number;
}

export interface ShiftSalesSummaryItem {
  shiftKey: ShiftSlot;
  shiftName: string;
  timeRange: string;
  salesTotal: number;
  cashTotal: number;
  cardTotal: number;
  cardFeeTotal?: number;
  cardServiceChargeTotal?: number;
  cardTipsTotal?: number;
  cardManualAdjustmentTotal?: number;
  cardNetTotal?: number;
  bankTotal: number;
  invoiceCount: number;
}

export interface UnifiedSoldItemSummary {
  itemName: string;
  quantity: number;
  totalAmount: number;
}

export interface DailyCashRecord {
  id: string;
  branchId: string;
  branchName?: string;
  date: string; // YYYY-MM-DD
  closingCategory?: CashClosingCategory;
  shiftSlot?: ShiftSlot;
  shiftLabel?: string;
  openedAt: string;
  closedAt?: string;
  openedBy: string;
  closedBy?: string;
  collectedByRole?: CashCollectorRole;
  collectedByRoleLabel?: string;
  collectedByName?: string;
  collectedByUserId?: string;
  handoverConfirmedAt?: string;
  totalCashCollected?: number;
  isLocked?: boolean;
  openingCash: number;
  cashSales: number;
  customerPayments: number;
  driverCollections?: number;
  otherCashIn?: number;
  cashExpenses: number;
  teaExpenses?: number;
  cashPurchasesOnly?: number;
  creditPurchasesTotal?: number;
  totalPurchaseReturns?: number;
  purchaseReturnCashReceived?: number;
  otherCashOut?: number;
  supplierPayments: number;
  salaryAndAdvancesOut?: number;
  refundsOut?: number;
  salesReturnsTotal?: number;
  salesReturnCashRefunds?: number;
  grossSalesTotal?: number;
  cardSalesTotal?: number;
  cardFeeTotal?: number;
  cardServiceChargeTotal?: number;
  cardTipsTotal?: number;
  cardManualAdjustmentTotal?: number;
  cardSalesNet?: number;
  cardTipsDetails?: CardTipSummaryItem[];
  bankSalesTotal?: number;
  creditSalesTotal?: number;
  mobileDailySales?: number;
  watchDailySales?: number;
  serviceDailySales?: number;
  expectedClosingCash: number;
  actualCountedCash?: number;
  cashDifference?: number;
  status: CashClosingStatus;
  discrepancyReason?: string;
  ownerApprovalStatus?: 'approved' | 'pending_approval' | 'rejected';
  approvedBy?: string;
  approvedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  reopenedBy?: string;
  reopenedAt?: string;
  reopenReason?: string;
  closingRefNumber?: string; // Unique CC-YYYY-XXXX reference linked to Driver & Supervisor portals
  driverCollectionId?: string;
  driverCollectionStatus?: BranchCashCollectionStatus;
  shiftSalesBreakdown?: ShiftSalesSummaryItem[];
  itemSummarySnapshot?: UnifiedSoldItemSummary[];
  notes?: string;
  createdAt: string;
}

export type MobileStatus = 'in_stock' | 'sold' | 'reserved' | 'transferred' | 'damaged' | 'returned' | 'in_warranty' | 'out_of_stock';
export type DeviceType = 'Android' | 'Keypad' | 'iPhone';
export type RecordCategory = 'mobile' | 'watch' | 'repairing' | 'general_accessories';

export interface MobileDevice {
  id: string;
  branchId: string;
  category?: RecordCategory;
  itemCategory?: 'mobile' | 'accessory';
  deviceType?: DeviceType;
  brand: string;
  model: string;
  nameEn?: string;
  localName?: string;
  nameSecondary?: string;
  translations?: Partial<Record<Language, string>>;
  productCode?: string;
  storageRam: string;
  ram?: string;
  storage?: string;
  color: string;
  imei1: string; // Primary unique IMEI
  imei2?: string;
  serialNumber?: string;
  purchasePrice: number;
  sellingPrice: number;
  barcodePrintPrice?: number;
  mrp?: number;
  costCode?: string; // Permanent 10-letter cipher saved at purchase
  numericCostCode?: string; // 10-digit numeric code saved at purchase
  priceCode?: string; // Alias synced with costCode
  warrantyPeriod?: string;
  unit?: string;
  piecesPerBox?: number;
  quantity?: number;
  minStockAlert?: number;
  status: MobileStatus;
  supplierId?: string;
  supplierName?: string;
  purchaseInvoiceId?: string;
  purchaseInvoiceNumber?: string;
  purchaseDate?: string;
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  saleInvoiceId?: string;
  saleInvoiceNumber?: string;
  saleDate?: string;
  notes?: string;
  description?: string;
  barcode?: string;
  historicalBarcodes?: string[];
  historicalNames?: string[];
  imageUrl?: string;
  batchId?: string;
  batchNumber?: string;
  batchBarcode?: string;
  distributorName?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  createdAt: string;
}

export interface BatchAllocation {
  batchId: string;
  batchNumber: string;
  qty: number;
  unitCost: number;
  priceCode?: string;
  warranty?: string;
  batchBarcode?: string;
  distributorName?: string;
}

export interface StockBatch {
  id: string;
  batchNumber: string;
  branchId: string;
  category?: RecordCategory;
  itemId: string;
  itemType: 'mobile' | 'watch' | 'accessory' | 'service';
  productCode?: string;
  barcode: string;
  batchBarcode: string;
  nameEn: string;
  localName?: string;
  brand?: string;
  model?: string;
  color?: string;
  ram?: string;
  storage?: string;
  warrantyPeriod?: string;
  purchasePrice: number;
  sellingPrice: number;
  barcodePrintPrice?: number;
  costCode?: string;
  priceCode?: string;
  numericCostCode?: string;
  initialQty: number;
  remainingQty: number;
  purchaseInvoiceId?: string;
  purchaseInvoiceNumber?: string;
  supplierId?: string;
  supplierName?: string;
  distributorName?: string;
  purchaseDate: string;
  isDefaultMigrationBatch?: boolean;
  isDeleted?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export interface WatchItem {
  id: string;
  branchId: string;
  category?: RecordCategory;
  brand: string;
  model: string;
  nameEn?: string;
  localName?: string;
  nameSecondary?: string;
  translations?: Partial<Record<Language, string>>;
  itemCode?: string;
  deviceType?: DeviceType;
  color: string;
  ram?: string;
  storage?: string;
  serialNumber: string;
  barcode: string;
  purchasePrice: number;
  sellingPrice: number;
  barcodePrintPrice?: number;
  mrp?: number;
  costCode?: string;
  numericCostCode?: string;
  priceCode?: string;
  warrantyPeriod?: string;
  unit?: string;
  piecesPerBox?: number;
  stock: number;
  minStockAlert: number;
  supplierName?: string;
  description?: string;
  historicalBarcodes?: string[];
  historicalNames?: string[];
  imageUrl?: string;
  distributorName?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  createdAt: string;
}

export interface AccessoryItem {
  id: string;
  branchId?: string;
  nameEn: string;
  localName?: string;
  nameSecondary?: string;
  translations?: Partial<Record<Language, string>>;
  brand: string;
  deviceType?: DeviceType;
  modelCompatibility?: string;
  color?: string;
  ram?: string;
  storage?: string;
  sku: string;
  itemCode?: string;
  barcode: string;
  historicalBarcodes?: string[];
  historicalNames?: string[];
  imageUrl?: string;
  category: string; // Service Spare Parts, Batteries, Displays, Flex Cables, Connectors, Repair Kits
  recordCategory?: RecordCategory;
  purchasePrice: number;
  sellingPrice: number;
  barcodePrintPrice?: number;
  mrp?: number;
  costCode?: string;
  numericCostCode?: string;
  priceCode?: string;
  warrantyPeriod?: string;
  unit?: string;
  piecesPerBox?: number;
  noStockServiceWork?: boolean;
  noStockWorkKind?: NoStockWorkKind;
  noStockTargetCategory?: NoStockTargetCategory;
  stock: number;
  minStockAlert: number;
  supplierName?: string;
  distributorName?: string;
  description?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  createdAt: string;
}

export type NoStockWorkKind = 'no_stock_item' | 'service_work';
export type NoStockTargetCategory = 'normal' | 'mobile' | 'watch' | 'general_accessories' | 'repairing';

export interface NoStockServiceItem {
  id: string;
  branchId?: string;
  category?: RecordCategory;
  noStockWorkKind?: NoStockWorkKind;
  noStockTargetCategory?: NoStockTargetCategory;
  serviceCode: string;
  serviceName: string;
  localName?: string;
  translations?: Partial<Record<Language, string>>;
  sellingPrice: number;
  description?: string;
  isActive: boolean;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  createdAt: string;
  updatedAt?: string;
}

export type TransactionType = 'mobile' | 'watch' | 'service' | 'accessory' | 'no_stock_service';
export type InvoiceStatus = 'posted' | 'unposted' | 'draft' | 'held' | 'cancelled';
export type InvoiceFormatType = 'normal' | 'vat' | 'mobile' | 'watch' | 'service' | 'warranty_a4';
export type PaymentMethod = 'cash' | 'card' | 'bank_transfer' | 'credit' | 'split';

export interface SplitPaymentDetails {
  cash: number;
  card: number;
  bankTransfer: number;
  credit: number;
}

export interface LineItem {
  itemId: string;
  itemType?: TransactionType;
  isNoStockService?: boolean;
  noStockTargetCategory?: NoStockTargetCategory;
  productCode?: string;
  nameEn: string;
  localName?: string;
  nameSecondary?: string;
  translations?: Partial<Record<Language, string>>;
  category?: string;
  recordCategory?: RecordCategory;
  brand?: string;
  model?: string;
  color?: string;
  ram?: string;
  storage?: string;
  unit?: string; // e.g. PCS, BOX, SET
  unitMode?: 'piece' | 'box';
  boxQty?: number;
  piecesPerBox?: number;
  imei1?: string;
  imei2?: string;
  serialNumber?: string;
  barcode?: string;
  historicalBarcodes?: string[];
  historicalNames?: string[];
  imageUrl?: string;
  warranty?: string;
  distributorName?: string;
  quantity: number;
  unitPrice: number; // Supplier Cost per unit (in selected purchase currency or QR)
  supplierCost?: number; // Foreign or base supplier unit cost
  convertedQty?: number; // Stock converted qty (e.g. Qty * pack factor)
  unitCost?: number; // Base QAR unit cost before expenses
  sellingPrice?: number; // Target retail selling price (QAR)
  barcodePrintPrice?: number; // Independent MRP / Shelf Price printed on barcode labels
  newCost?: number; // Landed QAR unit cost (with currency rate + additional expenses - discount)
  mrp?: number;
  purchaseCost?: number; // COGS tracking
  costCode?: string; // Permanent letter cipher saved at purchase
  numericCostCode?: string; // Numeric digits derived from cost
  priceCode?: string;
  availableStock?: number;
  minAllowedPrice?: number;
  discountPercent?: number;
  discount: number;
  total: number;
  batchId?: string;
  batchNumber?: string;
  batchBarcode?: string;
  batchAllocations?: BatchAllocation[];
  priceCodeEdited?: boolean;
  isExpenseProduct?: boolean;
  linkedExpenseProductId?: string;
}

export interface PurchaseInvoice {
  id: string;
  branchId: string;
  category?: RecordCategory;
  type: TransactionType;
  invoiceNumber: string; // Doc. No.
  supplierBillNumber?: string; // Supp Inv. No.
  poNumber?: string; // PO No
  accountCategory?: string; // Account Category (e.g. Mobile Phones, Watches, Spare Parts)
  subCategory?: string; // Sub Category
  salesman?: string; // Buyer / Salesman
  goodsReceiptOnly?: boolean; // Post as Goods Receipts (Stock only No Accounts Entry)
  purchaseDate: string;
  partyId: string;
  partyName: string;
  partyPhone?: string;
  supplierPreviousOutstanding?: number;
  paymentType?: 'cash' | 'credit' | 'partial';
  advancePaid?: number; // Advance (PV Already Entered)
  items: LineItem[];
  subtotal: number; // Total in purchase currency
  supplierCostInQr?: number; // Subtotal converted to QAR
  additionalExpenses?: number; // Freight / customs / extra cost in QAR
  discountPercent?: number; // Discount %
  discount: number; // Discount Amt in QAR
  tax: number;
  totalAmount: number; // GRAND TOTAL in QAR
  paidAmount: number;
  balance: number;
  paymentMethod: PaymentMethod;
  purchaseCurrency?: string; // e.g. 'QR', 'QAR', 'USD', 'AED', 'NPR', 'INR'
  currency?: CurrencyCode;
  exchangeRate?: number; // Curr. Rate to QAR
  baseAmountQar?: number;
  notes?: string;
  attachmentUrl?: string;
  attachmentDocId?: string;
  status: InvoiceStatus;
  settlementStatus?: 'unpaid' | 'partially_paid' | 'paid';
  isFinalized: boolean; // Locked once true
  lastCorrectedBy?: string;
  lastCorrectionReason?: string;
  needsRecheck?: boolean;
  lastEditedAt?: string;
  lastEditedBy?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  branchCode?: string;
  branchShopName?: string;
  branchShopNameAr?: string;
  branchName?: string;
  branchAddress?: string;
  branchAddressAr?: string;
  branchPhone?: string;
  branchTaxInfo?: string;
  employeeId?: string;
  createdBy: string;
  employeeName: string;
  purchaseTime?: string;
  createdAt: string;
}

export interface SalesInvoice {
  id: string;
  branchId: string;
  category?: RecordCategory;
  type: TransactionType;
  invoiceFormat?: InvoiceFormatType;
  invoiceNumber: string;
  saleDate: string;
  saleTime?: string;
  invoiceTime?: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  customerAddress?: string;
  items: LineItem[];
  subtotal: number;
  discount: number;
  tax: number;
  grandTotal: number;
  paidAmount: number;
  receivedAmount?: number;
  returnChange?: number;
  balance: number;
  paymentMethod: PaymentMethod;
  splitPayment?: SplitPaymentDetails;
  cardGrossAmount?: number;
  cardFeePercent?: number;
  cardFeeAmount?: number;
  originalCardFeeAmount?: number;
  cardFeeRoundingAdjustment?: number;
  cardServiceChargeAmount?: number;
  cardTipsAmount?: number;
  cardTipsRecipientType?: CardTipRecipientType;
  cardTipsRecipientName?: string;
  cardTipsPaymentDate?: string;
  cardManualAdjustment?: number;
  cardAdjustmentBy?: string;
  cardAdjustmentReason?: string;
  cardTotalDeduction?: number;
  cardNetAmount?: number;
  cardFeeDeduction?: number;
  currency?: CurrencyCode;
  exchangeRate?: number;
  baseAmountQar?: number;
  // Loss sale protection metadata
  isLossSale?: boolean;
  lossApprovedBy?: string;
  lossApprovalReason?: string;
  lossApprovedAt?: string;
  notes?: string;
  status: InvoiceStatus;
  isFinalized: boolean;
  needsRecheck?: boolean;
  lastEditedAt?: string;
  lastEditedBy?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  branchCode?: string;
  branchShopName?: string;
  branchShopNameAr?: string;
  branchName?: string;
  branchAddress?: string;
  branchAddressAr?: string;
  branchPhone?: string;
  branchTaxInfo?: string;
  employeeId?: string;
  printerSnapshot?: Partial<BranchPrinterConfig>;
  createdBy: string;
  employeeName: string;
  createdAt: string;
}

export type ServiceStatus =
  | 'Received'
  | 'Under Inspection'
  | 'Waiting for Parts'
  | 'In Progress'
  | 'Completed'
  | 'Ready'
  | 'Delivered'
  | 'Cancelled';

export interface ServiceAccessoriesChecklist {
  simCard: boolean;
  battery: boolean;
  charger: boolean;
  antenna: boolean;
  memoryCard: boolean;
  backCover: boolean;
  other: string;
}

export interface ServicePartUsed {
  partId: string;
  nameEn: string;
  localName?: string;
  quantity: number;
  unitCost: number;
  sellingPrice: number;
}

export interface ServiceJob {
  id: string;
  branchId: string;
  category?: RecordCategory;
  jobNumber: string;
  originalInvoiceNumber?: string;
  serviceDate: string;
  customerName: string;
  customerPhone: string;
  deviceType: string;
  brand: string;
  model: string;
  imeiOrSerial: string;
  imei2?: string;
  problemDescription: string;
  accessoriesReceived: string;
  accessoriesChecklist?: ServiceAccessoriesChecklist;
  technicianId?: string;
  technicianName: string;
  status: ServiceStatus;
  partsUsed: ServicePartUsed[];
  partsCost: number;
  labourCharge: number;
  totalAmount: number;
  advancePaid: number;
  balanceDue: number;
  deliveryDate?: string;
  warrantyDetails?: string;
  customerSignature?: string;
  technicianSignature?: string;
  notes?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  branchShopName?: string;
  branchName?: string;
  branchAddress?: string;
  branchAddressAr?: string;
  branchPhone?: string;
  branchTaxInfo?: string;
  employeeId?: string;
  employeeName?: string;
  createdBy: string;
  createdAt: string;
}

export type PartyType = 'customer' | 'supplier' | 'both';
export type PartyCategory = 'mobile' | 'watch' | 'accessory' | 'service' | 'general';

export interface Party {
  id: string;
  branchId?: string;
  isSharedSupplier?: boolean;
  sharedBranchIds?: string[];
  code?: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  type: PartyType;
  category: PartyCategory;
  openingBalance: number;
  currentBalance: number; // positive = customer owes shop, negative = shop owes supplier
  creditLimit?: number;
  crNumber?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  createdAt: string;
}

export interface PartyTransaction {
  id: string;
  branchId: string;
  partyId: string;
  type: 'purchase' | 'sale' | 'payment_made' | 'payment_received' | 'return' | 'adjustment';
  referenceInvoice?: string;
  previousBalance: number;
  amount: number;
  balanceAfter: number;
  notes?: string;
  date: string;
  createdBy: string;
  createdAt: string;
}

export type VoucherPaymentType = 'cash' | 'bank' | 'card' | 'cheque' | 'tt';

export interface PaymentVoucherBranchSnapshot {
  branchId: string;
  branchCode: string;
  branchName: string;
  shopName: string;
  shopNameAr?: string;
  address: string;
  addressAr?: string;
  phone: string;
  taxInfo?: string;
  capturedAt: string;
}

export interface PaymentVoucherClearedInvoice {
  purchaseId: string;
  refNo: string;
  supplierBillNumber?: string;
  date: string;
  salesPerson: string;
  type: string; // e.g. 'PR'
  storeId: string;
  particulars: string;
  lpoNo?: string;
  invoiceAmount: number;
  paidBefore: number;
  balanceBefore: number;
  discount: number;
  clearingAmt: number;
  remainingAfter: number;
  statusAfter?: 'partially_paid' | 'paid';
}

export interface PaymentVoucher {
  id: string;
  pvNumber: string; // e.g. PV-MAIN-0001 or PV-2026-0001
  pvRefNo?: string;
  sequenceNo?: number;
  pvIdNo?: string;
  mpvNo?: string;
  branchId: string;
  branchSnapshot?: PaymentVoucherBranchSnapshot;
  branchCode?: string;
  date: string;
  supplierId: string;
  supplierName: string;
  purchaseReference?: string;
  amount: number;
  totalDiscount?: number;
  paymentMode: PaymentMethod;
  voucherPaymentType?: VoucherPaymentType;
  cashOrBankAccount: string; // e.g. MAIN CASH / QNB Business Bank
  transactionReference?: string;
  beingFor?: string;
  discountAccount?: string;
  discountDetails?: string;
  preparedBy?: string;
  jobNo?: string;
  costCenter?: string;
  category?: string;
  subCategory?: string;
  subCategory2?: string;
  isAdvancePv?: boolean;
  status?: 'posted' | 'unposted';
  clearedInvoices?: PaymentVoucherClearedInvoice[];
  previousSupplierBalance?: number;
  remainingSupplierBalance?: number;
  remarks?: string;
  voucherSource?: 'manual' | 'auto_weekly';
  driverCollectionId?: string;
  driverName?: string;
  billNumber?: string;
  collectionDate?: string;
  attachmentDocId?: string;
  attachmentUrl?: string;
  lastEditedAt?: string;
  lastEditedBy?: string;
  lastEditReason?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  branchShopName?: string;
  branchName?: string;
  branchAddress?: string;
  branchAddressAr?: string;
  branchPhone?: string;
  branchTaxInfo?: string;
  employeeId?: string;
  employeeName?: string;
  createdBy: string;
  createdAt: string;
}

export interface DriverBrandBreakdownItem {
  brand: string;
  productName?: string;
  invoiceNumber?: string;
  salesmanId?: string;
  salesmanName?: string;
  amount: number;
}

export interface DriverCollection {
  id: string;
  receiptNumber: string; // e.g. DRV-REC-0001
  branchId: string;
  branchName?: string;
  driverId: string;
  driverName: string;
  salesmanId?: string;
  salesmanName?: string;
  brandName?: string;
  productName?: string;
  brandBreakdown?: DriverBrandBreakdownItem[];
  billNumber?: string;
  collectionDate: string;
  collectionTime: string;
  dailyClosingRef?: string;
  shopName: string;
  totalBillAmount?: number;
  cashSales?: number;
  cardSales?: number;
  salesReturn?: number;
  totalCashCollected?: number;
  amountGivenToSupervisor?: number;
  pendingDriverBalance?: number;
  expectedCollection: number;
  actualAmountReceived: number;
  difference: number;
  paymentMethod: PaymentMethod;
  receivedBy: string;
  confirmedBySupervisor?: string;
  confirmedAt?: string;
  linkedPvId?: string;
  linkedPvNumber?: string;
  allocatedSupplierId?: string;
  allocatedSupplierName?: string;
  allocatedVoucherAmount?: number;
  status: 'collected' | 'pending' | 'verified';
  remarks?: string;
  createdAt: string;
}

export type DriverCollectionTaskStatus =
  | 'assigned'
  | 'cash_collected'
  | 'submitted_to_supervisor'
  | 'received_confirmed'
  | 'challan_approved'
  | 'disputed';

export interface DriverCollectionAuditEntry {
  action: string;
  status: DriverCollectionTaskStatus;
  performedBy: string;
  role: UserRole;
  timestamp: string;
  notes?: string;
}

export interface DriverCollectionTask {
  id: string;
  taskNumber: string; // e.g. DCT-2026-0001
  branchId: string;
  branchName: string;
  invoiceId: string;
  invoiceNumber: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  salesmanId?: string;
  salesmanName?: string;
  brandName?: string;
  productName?: string;
  brandBreakdown?: DriverBrandBreakdownItem[];
  outstandingAmount: number;
  collectionAmount: number;
  collectedCash?: number;
  physicalCashReceived?: number;
  driverId: string;
  driverName: string;
  assignedByUserId: string;
  assignedByName: string;
  assignedAt: string;
  instructions?: string;
  driverReceiptRef?: string;
  driverNotes?: string;
  collectedAt?: string;
  submittedAt?: string;
  supervisorName?: string;
  supervisorConfirmRef?: string;
  confirmedAt?: string;
  mismatchReason?: string;
  status: DriverCollectionTaskStatus;
  auditTrail: DriverCollectionAuditEntry[];
  createdAt: string;
}

export type CashbookType = 'cash_in' | 'cash_out';
export type ExpenseCategory =
  | 'sale'
  | 'purchase'
  | 'customer_payment'
  | 'supplier_payment'
  | 'driver_collection'
  | 'refund'
  | 'salary'
  | 'staff_advance'
  | 'rent'
  | 'electricity'
  | 'water'
  | 'internet'
  | 'transport'
  | 'maintenance'
  | 'shop_supplies'
  | 'tea_expense'
  | 'marketing'
  | 'service_revenue'
  | 'other_income'
  | 'other_expense'
  | 'capital_investment'
  | string;

export interface CashbookEntry {
  id: string;
  branchId?: string;
  voucherNumber?: string;
  type: CashbookType;
  category: ExpenseCategory;
  amount: number;
  paymentMethod: PaymentMethod;
  currency?: CurrencyCode;
  exchangeRate?: number;
  baseAmountQar?: number;
  referenceId?: string;
  referenceType?: 'sale' | 'purchase' | 'service' | 'party_payment' | 'driver_collection' | 'salary' | 'advance' | 'return' | 'direct';
  partyName?: string;
  description: string;
  approvedBy?: string;
  attachmentDocId?: string;
  date: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  branchShopName?: string;
  branchName?: string;
  branchPhone?: string;
  employeeId?: string;
  employeeName?: string;
  rechargeMonthKey?: string;
  rechargeSalesTotal?: number;
  rechargeProfitTotal?: number;
  rechargeInvoiceNumber?: string;
  createdBy: string;
  createdAt: string;
}

export interface StockAdjustment {
  id: string;
  branchId: string;
  module: 'mobile' | 'watch' | 'accessory';
  itemId: string;
  itemLabel: string;
  type: 'damaged' | 'correction' | 'return';
  quantityChange: number;
  imei?: string;
  batchId?: string;
  batchNumber?: string;
  batchAllocations?: BatchAllocation[];
  reason: string;
  authorizedBy: string;
  createdAt: string;
}

export type StockCheckItemStatus = 'Not Checked' | 'Stock OK' | 'Short Stock' | 'Excess Stock' | 'No Stock';

export interface StockCheckItem {
  itemId: string;
  module: 'mobile' | 'watch' | 'accessory';
  productName: string;
  localName?: string;
  itemCode?: string;
  barcode: string;
  category: string;
  ram?: string;
  storage?: string;
  color?: string;
  systemStock: number;
  costPrice: number;
  priceCode?: string;
  physicalCount: number | null; // null = Not Checked yet; >=0 = scanned or entered count
  shortQty: number;
  excessQty: number;
  status: StockCheckItemStatus;
  scanCount: number;
  lastScannedAt?: string;
}

export interface StockCheckingApprovalAction {
  id: string;
  employeeName?: string;
  employeeId?: string;
  branchId?: string;
  performedBy?: string;
  role: UserRole;
  timestamp: string;
  action: 'saved' | 'draft_saved' | 'submitted' | 'approved' | 'rejected' | 'cancelled' | 'edited' | 'completed';
  previousStatus?: string;
  newStatus?: string;
  rejectionReason?: string;
  reason?: string;
  notes?: string;
}

export interface StockCheckSession {
  id: string;
  sessionNumber: string; // e.g. SCK-2026-0001
  branchId: string;
  branchName: string;
  checkedByUserId: string;
  checkedByName: string;
  checkedByRole: UserRole;
  status: 'draft' | 'pending_approval' | 'approved' | 'rejected' | 'completed' | 'cancelled';
  items: StockCheckItem[];
  totalSystemQty: number;
  totalPhysicalQty: number;
  totalShortQty: number;
  totalExcessQty: number;
  totalShortValue: number;
  totalExcessValue: number;
  shortageBillId?: string;
  shortageBillNumber?: string;
  adjustmentApproved?: boolean;
  adjustmentApprovedBy?: string;
  adjustmentApprovedAt?: string;
  submittedBy?: string;
  submittedAt?: string;
  rejectedBy?: string;
  rejectedAt?: string;
  rejectionReason?: string;
  approvalHistory?: StockCheckingApprovalAction[];
  notes?: string;
  createdAt: string;
  updatedAt?: string;
  completedAt?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
}

export type StockShortageBillStatus =
  | 'Draft'
  | 'Pending Admin Approval'
  | 'Approved'
  | 'Submitted to Company'
  | 'Company Payment Received'
  | 'Closed';

export interface StockShortageBillItem {
  itemId: string;
  module: 'mobile' | 'watch' | 'accessory';
  barcode: string;
  itemCode?: string;
  productName: string;
  category?: string;
  systemStock: number;
  physicalCount: number;
  shortQty: number;
  costPrice: number;
  shortValue: number;
}

export interface StockShortageBill {
  id: string;
  billNumber: string; // e.g. SSB-2026-0001
  sessionId: string;
  sessionNumber: string;
  branchId: string;
  branchName: string;
  createdByUserId: string;
  createdByName: string;
  items: StockShortageBillItem[];
  totalShortQty: number;
  totalShortValue: number;
  status: StockShortageBillStatus;
  approvedBy?: string;
  approvedAt?: string;
  companySubmittedAt?: string;
  companyRef?: string;
  companyPaymentAmount?: number;
  companyPaymentDate?: string;
  closedAt?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AuditLog {
  id: string;
  userId?: string;
  userRole?: string;
  branchId?: string;
  action: string;
  module: string;
  recordId: string;
  previousValue?: string;
  newValue?: string;
  reason?: string;
  details: string;
  performedBy: string;
  timestamp: string;
}

export interface SalesReturn {
  id: string;
  branchId: string;
  returnNumber: string;
  originalInvoiceNumber: string;
  originalInvoiceId?: string;
  returnDate: string;
  type: 'mobile' | 'watch' | 'service' | 'accessory';
  customerId?: string;
  customerName: string;
  customerPhone?: string;
  items: LineItem[];
  totalRefund: number;
  cashRefundAmount?: number;
  refundMethod: PaymentMethod;
  creditNoteIssued?: boolean;
  reason: string;
  condition: 'good_restock' | 'damaged' | 'faulty';
  branchCode?: string;
  branchShopName?: string;
  branchShopNameAr?: string;
  branchName?: string;
  branchAddress?: string;
  branchAddressAr?: string;
  branchPhone?: string;
  branchTaxInfo?: string;
  processedBy: string;
  createdAt: string;
}

export type PurchaseReturnStatus =
  | 'Received'
  | 'Not Received'
  | 'Defective'
  | 'Pending Supplier Confirmation';

export interface PurchaseReturn {
  id: string;
  branchId: string;
  returnNumber: string;
  originalPurchaseNumber: string;
  originalPurchaseId?: string;
  returnDate: string;
  type: 'mobile' | 'watch' | 'service' | 'accessory';
  supplierId: string;
  supplierName: string;
  items: LineItem[];
  returnAmount: number;
  /** Cash physically received at the time of this new purchase return; absent on legacy records. */
  cashReceivedAmount?: number;
  status: PurchaseReturnStatus;
  reason: string;
  supplierBalanceAdjusted: boolean;
  stockDeducted?: boolean;
  branchCode?: string;
  branchShopName?: string;
  branchShopNameAr?: string;
  branchName?: string;
  branchAddress?: string;
  branchAddressAr?: string;
  branchPhone?: string;
  branchTaxInfo?: string;
  processedBy: string;
  createdAt: string;
}

export type WarrantyStatus =
  | 'sent_to_service_center'
  | 'received_fixed'
  | 'received_replaced'
  | 'received_rejected'
  | 'delivered_to_customer';

export interface WarrantyTicket {
  id: string;
  branchId?: string;
  rmaNumber: string;
  customerName: string;
  customerPhone: string; // MANDATORY ON WARRANTY BILL
  itemType: 'mobile' | 'watch' | 'service' | 'electronics';
  brand: string;
  model: string;
  imeiOrSerial: string;
  problemDescription: string;
  sentDate: string;
  serviceCenterName: string;
  expectedReturnDate?: string;
  receivedDate?: string;
  status: WarrantyStatus;
  resolutionNotes?: string;
  replacedSerialOrImei?: string;
  warrantyBillUrl?: string;
  createdBy: string;
  receivedBy?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
  deleteReason?: string;
  createdAt: string;
}

export type WarrantyCollectionStatus =
  | 'created_by_branch'
  | 'assigned_to_driver'
  | 'collected_by_driver'
  | 'submitted_to_supervisor'
  | 'physically_verified'
  | 'sent_to_company'
  | 'completed';

export interface WarrantyCollectionAuditEntry {
  action: string;
  status: WarrantyCollectionStatus;
  performedBy: string;
  role: UserRole;
  timestamp: string;
  notes?: string;
}

export interface WarrantyCollectionTask {
  id: string;
  warrantyRefNumber: string; // e.g. WRN-2026-0001
  branchId: string;
  branchName: string;
  customerName: string;
  customerPhone: string;
  itemType: 'mobile' | 'watch' | 'electronics' | 'other';
  brandName: string;
  productName: string;
  productModel: string;
  imeiOrSerial?: string;
  warrantyDetails?: string;
  problemDescription: string;
  collectionDate: string;
  assignedDriverId?: string;
  assignedDriverName?: string;
  assignedByName?: string;
  assignedAt?: string;
  driverReceiptRef?: string;
  driverNotes?: string;
  collectedAt?: string;
  submittedToSupervisorAt?: string;
  supervisorId?: string;
  supervisorName?: string;
  verifiedAt?: string;
  verificationNotes?: string;
  companyName?: string;
  companyDispatchDate?: string;
  companyRefNumber?: string;
  trackingNumber?: string;
  completedAt?: string;
  completionNotes?: string;
  notes?: string;
  // Warranty Service Fee / Collection Receipt Support
  collectionFeeAmount?: number;
  collectedAmount?: number;
  paymentStatus?: 'unpaid' | 'partial' | 'paid';
  paymentMethod?: PaymentMethod;
  paymentReceiptNumber?: string;
  paidAt?: string;
  paidBy?: string;
  paymentHistory?: {
    id: string;
    receiptNumber: string;
    amount: number;
    method: PaymentMethod;
    collectedBy: string;
    collectedAt: string;
    notes?: string;
  }[];
  status: WarrantyCollectionStatus;
  auditTrail: WarrantyCollectionAuditEntry[];
  createdBy: string;
  createdAt: string;
  isDeleted?: boolean;
}

export interface AttendanceRecord {
  id: string;
  branchId: string;
  employeeId: string;
  employeeName: string;
  date: string; // YYYY-MM-DD
  status: 'present' | 'absent' | 'leave';
  leavePaid?: boolean;
  notes?: string;
  markedBy: string;
  createdAt: string;
}

export interface AdvanceLoan {
  id: string;
  branchId: string;
  employeeId: string;
  employeeName: string;
  advanceDate: string;
  amount: number;
  reason: string;
  monthlyDeduction: number;
  remainingBalance: number;
  approvedBy: string;
  createdAt: string;
}

export interface SalaryPayment {
  id: string;
  voucherNumber: string; // SAL-YYYY-MM-XXXX
  branchId: string;
  employeeId: string;
  employeeName: string;
  month: string; // YYYY-MM
  baseSalary: number;
  workingDays: number;
  paidLeaveDays: number;
  unpaidLeaveDays: number;
  advanceDeduction: number;
  otherDeductions: number;
  netPayable: number;
  paymentMethod: PaymentMethod;
  paidDate: string;
  paidBy: string;
  notes?: string;
  createdAt: string;
}

export type DocumentCategory =
  | 'Branch Documents'
  | 'Company Documents'
  | 'Purchase Invoices'
  | 'Sales Invoices'
  | 'Supplier Bills'
  | 'Payment Vouchers'
  | 'Driver Receipts'
  | 'Expense Receipts'
  | 'Employee Documents'
  | 'Employee ID Copies'
  | 'Salary Vouchers'
  | 'Warranty Documents'
  | 'Service Job Sheets'
  | 'Return Documents'
  | 'Customer Documents'
  | 'Bank Documents'
  | 'Tax/VAT Documents'
  | 'Other Attachments';

export interface DocumentRecord {
  id: string;
  docNumber: string;
  name: string;
  category: DocumentCategory;
  branchId: string;
  relatedTransaction?: string;
  fileType: string; // pdf, jpg, png, etc.
  fileSizeBytes: number;
  dataUrl: string; // base64 or safe preview URL
  allowedRoles: UserRole[];
  uploadDate: string;
  uploadedBy: string;
  isArchived?: boolean;
  createdAt: string;
}

export interface LoginHistoryEntry {
  id: string;
  userId: string;
  userName: string;
  role: UserRole;
  branchId: string;
  method: 'pin' | 'password' | 'google_auth' | 'branch_staff';
  success: boolean;
  timestamp: string;
}

export type BackupScheduleType = 'daily' | 'weekly' | 'manual' | 'pre_restore';
export type RecoverableModuleKey =
  | 'customers'
  | 'suppliers'
  | 'products'
  | 'purchases'
  | 'sales'
  | 'service_jobs'
  | 'cashbook'
  | 'all';

export interface CloudBackupRecord {
  id: string;
  type: BackupScheduleType;
  status: 'completed' | 'failed';
  dateKey: string; // YYYY-MM-DD
  weekKey: string; // YYYY-Www
  createdAt: string;
  createdBy: string;
  recordCount: number;
  sizeBytes: number;
  checksum: string;
  countsByModule: {
    customers: number;
    suppliers: number;
    products: number;
    purchases: number;
    sales: number;
    serviceJobs: number;
    cashbook: number;
  };
  errorMessage?: string;
  adminBackupEmail?: string;
  connectedGoogleEmail?: string;
  isChunked?: boolean;
  chunkCount?: number;
  snapshot: Record<string, any>;
}

export interface RecoveryLogEntry {
  id: string;
  backupId: string;
  backupDate: string;
  mode: 'merge_missing' | 'overwrite_with_snapshot' | 'undelete_trash';
  modulesRecovered: RecoverableModuleKey[];
  recordsRestored: number;
  performedBy: string;
  userRole: UserRole;
  timestamp: string;
  notes?: string;
}

export interface BranchPresence {
  id: string; // matches branchId
  branchId: string;
  branchName: string;
  lastHeartbeatAt: string;
  activeUserId: string;
  activeUserName: string;
  activeUserRole: UserRole;
  deviceInfo?: string;
}

export interface StaffNotification {
  id: string;
  type:
    | 'password_change'
    | 'password_request'
    | 'system_alert'
    | 'import_alert'
    | 'driver_collection'
    | 'collection_dispute'
    | 'branch_security'
    | 'stock_shortage_bill'
    | 'stock_adjustment'
    | 'stock_checking'
    | 'warranty_collection'
    | 'daily_cash_closing'
    | 'staff_creation'
    | 'branch_creation'
    | 'statement_hisab_ok'
    | string;
  title: string;
  message: string;
  activityName?: string;
  transactionNumber?: string;
  amount?: number;
  fromBranchName?: string;
  toBranchName?: string;
  employeeName?: string;
  targetRoleLabel?: string;
  branchCode?: string;
  metaItems?: { label: string; value: string }[];
  currentStatus?: string;
  targetRoles?: UserRole[];
  targetUserIds?: string[];
  targetBranchIds?: string[];
  targetModule?: ModuleId;
  targetRecordId?: string;
  availableActions?: ('accept' | 'reject' | 'collect' | 'receive_payment' | 'confirm' | 'cancel')[];
  actionStatus?: 'pending' | 'accepted' | 'rejected' | 'collected' | 'paid' | 'confirmed' | 'cancelled';
  actionBy?: string;
  actionAt?: string;
  actionReason?: string;
  userId?: string;
  userName?: string;
  branchId?: string;
  branchName?: string;
  createdAt: string;
  read: boolean;
  readByUserIds?: string[];
  readBy?: string;
  readAt?: string;
  relatedRequestId?: string;
}

export interface PasswordChangeRequest {
  id: string;
  userId: string;
  userName: string;
  username?: string;
  branchId: string;
  branchName: string;
  reason?: string;
  requestedNewPasswordHash?: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedAt: string;
  resolvedBy?: string;
  resolvedAt?: string;
  resolutionNotes?: string;
}

export interface ImportBatchLog {
  id: string;
  sourceFileName: string;
  sourceFormat: 'csv' | 'xlsx' | 'mdb' | 'json';
  targetModule: 'products' | 'customers' | 'suppliers' | 'opening_stock';
  migrationMode?: 'single_table' | 'full_mdb_restore';
  migratedModules?: string[];
  branchId: string;
  duplicateStrategy: 'skip' | 'update' | 'keep_history' | 'import_as_new';
  importedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount?: number;
  warnings?: string[];
  createdRecordIds: { collection: string; id: string }[];
  updatedRecordSnapshots?: { collection: string; id: string; previousData: Record<string, any> }[];
  financialSummary?: Record<string, number>;
  rolledBack?: boolean;
  rolledBackAt?: string;
  rolledBackBy?: string;
  performedBy: string;
  timestamp: string;
}

export interface CashStatementRow {
  id: string;
  branch: string;
  branchId: string;
  date: string;
  ref: string;
  type: string;
  accountName: string;
  jobNo: string;
  employee: string;
  particulars: string;
  debit: number;
  credit: number;
  runningBalance: number;
  paymentMethod: PaymentMethod;
}

export interface FastSearchProduct {
  id: string;
  itemType: 'mobile' | 'watch' | 'accessory' | 'service' | 'no_stock_service';
  isNoStockService?: boolean;
  noStockWorkKind?: NoStockWorkKind;
  noStockTargetCategory?: NoStockTargetCategory;
  category?: string;
  recordCategory?: RecordCategory;
  productCode: string;
  barcode: string;
  nameEn: string;
  localName?: string;
  translations?: Partial<Record<Language, string>>;
  imageUrl?: string;
  brand: string;
  model: string;
  color?: string;
  unit: string;
  piecesPerBox?: number;
  purchasePrice: number;
  sellingPrice: number;
  barcodePrintPrice?: number;
  mrp?: number;
  costCode: string;
  priceCode: string;
  availableStock: number;
  imei1?: string;
  imei2?: string;
  serialNumber?: string;
  ram?: string;
  storage?: string;
  warrantyPeriod?: string;
  batches?: StockBatch[];
  matchedBatch?: StockBatch;
  searchTokens: string;
  raw: MobileDevice | WatchItem | AccessoryItem | NoStockServiceItem;
}

export type ErpAuditActionType =
  | 'BRANCH_CREATED'
  | 'BRANCH_UPDATED'
  | 'BRANCH_DEACTIVATED'
  | 'BRANCH_ACTIVATED'
  | 'BRANCH_DELETED'
  | 'STAFF_CREATED'
  | 'STAFF_UPDATED'
  | 'STAFF_TRANSFERRED'
  | 'STAFF_DEACTIVATED'
  | 'STAFF_ACTIVATED'
  | 'STAFF_DELETED'
  | 'PAYMENT_VOUCHER_UPDATED'
  | 'PAYMENT_VOUCHER_DELETED';

export interface ErpAuditLogEntry {
  id: string;
  actionType: ErpAuditActionType;
  action?: string;
  targetType: 'branch' | 'staff' | 'payment_voucher';
  targetId: string;
  targetName?: string;
  branchId?: string;
  userId?: string;
  role?: UserRole;
  performedBy: string;
  performedById?: string;
  performedByRole?: UserRole;
  timestamp: string;
  ipAddress?: string;
  beforeAfterSummary?: string;
  previousData?: Record<string, any> | null;
  newData?: Record<string, any> | null;
  reason?: string;
}

export interface DependencyCheckResult {
  allowed: boolean;
  blockers: string[];
  warnings: string[];
  hasHistoricalTransactions: boolean;
  summary: {
    activeEmployees?: number;
    nonZeroStockItems?: number;
    pendingVouchers?: number;
    unsettledInvoices?: number;
    openJobsOrTasks?: number;
    pendingQueueOrPrintJobs?: number;
    historicalRecordsCount?: number;
  };
}
export type AppReleaseStatus = 'active' | 'paused' | 'archived';

export interface AppReleaseRecord {
  id: string; // 'current' for active pointer, or 'v1.0.1' for history entries
  version: string; // Semantic version e.g. '1.0.1'
  channel: 'stable' | 'beta';
  status: AppReleaseStatus;
  title: string;
  releaseNotes: string;
  feedUrl: string; // HTTPS Firebase Hosting feed folder containing latest.yml
  downloadUrl: string; // HTTPS direct signed Windows installer URL
  sha512: string; // SHA-512 integrity hash from latest.yml
  fileSizeBytes: number;
  mandatory: boolean;
  signatureRequired: boolean;
  publisherName: string;
  minSupportedVersion: string;
  publishedBy: string;
  publishedByRole: UserRole;
  publishedAt: string;
  updatedAt: string;
}

// ============================================================================
// RECEIPT / CHANGE / RETURN DIARY (WARRANTY) — Standalone Branch-Isolated Diary
// Strictly non-inventory: ZERO impact on stock, purchases, sales, cashbook, or P&L
// ============================================================================
export type WarrantyDiaryEntryType =
  | 'receipt_product'
  | 'change_receipt_product'
  | 'bill_return_received';

export type WarrantyDiaryStatus =
  | 'SENDING_PRODUCT'
  | 'PENDING_PRODUCT'
  | 'PRODUCT_RECEIVED'
  | 'CHANGE_PRODUCT_RECEIVED'
  | 'RETURN_BILL_RECEIVED'
  | 'RECORDED'; // Legacy status preserved for seamless backward compatibility

export interface WarrantyDiaryPurchaseMatch {
  purchaseId: string;
  purchaseNumber: string;
  purchaseDate: string;
  supplierId?: string;
  supplierName: string;
  supplierPhone?: string;
  purchaseCost: number;
}

export interface WarrantyDiaryProductItem {
  id: string;
  itemCode?: string; // 1. Item Code (auto-filled on scan or manual)
  barcode?: string; // 2. Barcode (scanner-ready, optional)
  productName: string; // 3. Product Name (required manual or scanned)
  description?: string; // 4. Description / combined RAM & Storage GB + product note
  companyName?: string; // 5. Company / Brand Name
  displaySize?: string; // Legacy optional field (not displayed in UI or print)
  ramGb?: string; // RAM Capacity in GB (combined into Description, e.g. 8GB, 12GB)
  storageGb?: string; // Storage Capacity in GB/TB (combined into Description, e.g. 256GB, 512GB, 1TB)
  isFromCatalog?: boolean; // True when populated via Barcode Scan or Product Name catalog search (Read-Only product identity)
  quantity: number; // 6. Quantity (positive number)
  purchaseCost?: number; // 9. Unit Purchase Cost from Purchase History / Stock Master (NEVER selling price)
  totalCost?: number; // 10. Quantity * Purchase Cost (record-keeping only, zero accounting/purchase impact)
  amount?: number; // Synced with totalCost for backward compatibility
  supplierName?: string; // 11. Per-item Supplier Name (auto from single-supplier Purchase History, picker for multi-supplier, or manual)
  purchaseId?: string; // Optional reference to source Purchase History entry (read-only metadata)
  purchaseNumber?: string; // Optional reference to source Purchase invoice #
  purchaseDate?: string; // Optional reference to source Purchase date
  status?: WarrantyDiaryStatus; // 12. Per-item independent status (default: SENDING_PRODUCT)
  isLocked?: boolean; // Locked (View-Only) immediately after per-row Save
  savedAt?: string;
  savedBy?: string;
  lastEditedBy?: string;
  lastEditedAt?: string;
  originalProductName?: string; // Optional for change_receipt_product
  replacementProductName?: string; // Optional for change_receipt_product
  statusHistory?: WarrantyDiaryStatusHistoryItem[];
}

export interface WarrantyDiaryStatusHistoryItem {
  status: WarrantyDiaryStatus;
  date: string; // YYYY-MM-DD
  updatedBy: string; // Person name
  note?: string;
  timestamp: string; // ISO timestamp
  itemId?: string;
  itemName?: string;
}

export interface WarrantyDiaryEditAuditItem {
  editedBy: string;
  editedById?: string;
  editedByRole?: UserRole;
  editedAt: string; // ISO timestamp
  action: 'CREATED' | 'ITEM_SAVED' | 'ITEM_STATUS_UPDATED' | 'UNLOCKED_EDIT' | 'ENTRY_UPDATED' | 'UNDO_REVERT';
  itemId?: string;
  itemName?: string;
  previousValue?: string; // Old details before edit
  newValue?: string; // New details after edit
  summary?: string;
}

export interface WarrantyDiaryContact {
  id: string;
  branchId: string;
  branchName: string;
  contactName: string;
  mobileNumber: string;
  companyName: string; // Optional Company / Supplier Name
  isSupplier?: boolean;
  notes: string;
  createdBy: string;
  editedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WarrantyDiaryEntry {
  id: string;
  entryNumber?: string; // Auto Unique Bill / Ref #, e.g. WR-00001, WR-00002
  branchId: string;
  branchName: string;
  entryType: WarrantyDiaryEntryType;
  status: WarrantyDiaryStatus;
  supplierName?: string; // Auto-populated from Purchase History or manual
  productName: string; // Primary / combined product display name
  originalProductName?: string; // For Change Receipt Product
  replacementProductName?: string; // For Change Receipt Product
  barcode: string; // Optional primary barcode
  quantity: number; // Total quantity across items
  totalCost?: number; // Total Purchase Cost across items (record-keeping only, zero accounting impact)
  totalAmount?: number; // Synced with totalCost for backward compatibility
  items?: WarrantyDiaryProductItem[]; // Multi-row Sales-Invoice-style product entries
  entryDate: string; // YYYY-MM-DD (Qatar date)
  billNumber: string; // Auto-populated WR-00001 or manual Return Bill Number for bill_return_received
  contactId?: string; // Optional saved branch contact reference
  contactName?: string;
  contactMobile?: string;
  carriedBy: string; // Mandatory manual person name
  notes: string; // Warranty / Service / Change / Return Notes
  isLocked?: boolean; // Locked after save; requires password to edit
  statusHistory?: WarrantyDiaryStatusHistoryItem[];
  editAuditLog?: WarrantyDiaryEditAuditItem[];
  createdBy: string;
  createdByRole: UserRole;
  editedBy?: string;
  lastEditedBy?: string;
  lastEditedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WarrantyDiaryPermissions {
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
}

export interface WarrantyDiarySummary {
  totalReceipt: number;
  totalChange: number;
  totalReturn: number;
  totalRecords: number;
  totalReceiptQty: number;
  totalChangeQty: number;
  totalReturnQty: number;
  sendingCount: number;
  pendingCount: number;
  productReceivedCount: number;
  changeReceivedCount: number;
  returnBillReceivedCount: number;
}

export interface WarrantyDiaryProductSuggestion {
  id: string;
  itemCode?: string;
  name: string;
  description?: string;
  companyName?: string;
  displaySize?: string;
  ramGb?: string;
  storageGb?: string;
  barcode: string;
  purchaseCost: number; // Actual Purchase Cost from Purchase History / Stock Master (NEVER selling price)
  amount?: number; // Synced with purchaseCost for backward compatibility
  supplierName?: string; // Auto-resolved ONLY when unambiguous (single supplier); empty when multiple distinct suppliers exist
  supplierId?: string;
  supplierPhone?: string;
  hasMultipleSuppliers?: boolean; // True when product was purchased from 2+ distinct suppliers (never auto-select wrong supplier)
  distinctSuppliers?: string[]; // Unique supplier names from branch Purchase History
  purchaseMatches?: WarrantyDiaryPurchaseMatch[]; // Distinct supplier/cost options when purchased from multiple suppliers
  category: 'mobile' | 'watch' | 'accessory';
}

export type WarrantyDiaryPrinterPreset =
  | 'system_dialog'
  | 'epson_tm_u220'
  | 'thermal_58mm'
  | 'thermal_76mm'
  | 'thermal_80mm'
  | 'a4_printer'
  | 'zebra_gc420t';

export type WarrantyDiaryPaperSize =
  | '58mm'
  | '76mm'
  | '80mm'
  | 'A5'
  | 'A4'
  | '52x25mm'
  | 'custom';

export interface WarrantyDiaryPrintSettings {
  printerId: string;
  printerPreset: WarrantyDiaryPrinterPreset;
  paperSize: WarrantyDiaryPaperSize;
  customWidthMm: number;
  customHeightMm: number;
  orientation: 'portrait' | 'landscape';
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  fontFamily: 'sans' | 'mono' | 'serif';
  fontSizePt: number;
  scalePercent: number;
  textAlign: 'left' | 'center' | 'right';
  lineSpacing: number;
  printDensity: number;
  copies: number;
  showHeader: boolean;
  customHeaderText: string;
  showFooter: boolean;
  customFooterText: string;
  calibrationOffsetXmm: number;
  calibrationOffsetYmm: number;
}

export interface ExpenseProductStockItem {
  id: string;
  branchId: string;
  productName: string;
  itemCode?: string;
  barcode?: string;
  purchaseQuantity: number;
  purchasePrice: number;
  totalCost: number;
  availableQuantity: number;
  purchaseDate: string;
  supplier: string;
  invoiceReference: string;
  expenseStatus: 'in_stock' | 'partially_used' | 'consumed';
  lastExpenseOutDate?: string;
  lastExpenseOutInvoice?: string;
  sourceStockModule?: 'mobile' | 'watch' | 'accessory';
  sourceStockItemId?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  isDeleted?: boolean;
}

export interface ExpenseOutRecord {
  id: string;
  branchId: string;
  expenseProductId: string;
  productName: string;
  itemCode?: string;
  barcode?: string;
  invoiceReference?: string;
  quantityOut: number;
  unitCost: number;
  totalCost: number;
  date: string;
  remarks: string;
  issuedBy: string;
  status: 'active' | 'cancelled';
  cancelledAt?: string;
  cancelledBy?: string;
  expenseEntryId?: string;
  createdAt: string;
}

export interface AtmCardTransaction {
  id: string;
  type: 'atm_cash_close' | 'atm_cash_receive';
  branchId: string;
  sendingBranchId?: string;
  receivingBranchId?: string;
  atmCardReference?: string;
  billNumber?: string;
  billAmount: number;
  receivedAmount: number;
  pendingAmountAfter?: number;
  paymentDate: string;
  description?: string;
  atmBalanceBefore: number;
  atmBalanceAfter: number;
  cashDrawerBefore: number;
  cashDrawerAfter: number;
  sendingAtmBalanceBefore?: number;
  sendingAtmBalanceAfter?: number;
  sendingCashDrawerBefore?: number;
  sendingCashDrawerAfter?: number;
  receivedBy: string;
  authorizedBy: string;
  status: 'completed' | 'cancelled';
  cancelledAt?: string;
  cancelledBy?: string;
  excludedFromCashClosing: true;
  createdAt: string;
}

// ============================================================================
// SUPERVISOR & STORE MANAGEMENT PORTAL + DRIVER CASH COLLECTION PORTAL MODELS
// ============================================================================

export type BranchCashCollectionStatus =
  | 'pending_collection'
  | 'partial_collected'
  | 'driver_received'
  | 'handover_pending'
  | 'supervisor_received'
  | 'completed'
  | 'disputed'
  | 'cancelled';

export interface RecordEditHistoryEntry {
  id: string;
  editedByUserId: string;
  editedByName: string;
  editedByRole: UserRole;
  editedAt: string; // ISO timestamp
  date: string; // YYYY-MM-DD
  time: string; // HH:mm:ss
  reason?: string;
  fieldChanges: Array<{
    field: string;
    oldValue: string;
    newValue: string;
  }>;
}

export interface RecordCancelInfo {
  cancelledAt: string;
  cancelledByUserId: string;
  cancelledByName: string;
  cancelledByRole: UserRole;
  reason: string;
  confirmationWord: 'CANCEL';
  reversalEntryId?: string;
}

export interface PartialDriverCollectionEntry {
  id: string;
  receiptRef: string; // e.g. DCR-2026-0001
  amount: number;
  collectedAt: string;
  driverId: string;
  driverName: string;
  remarks?: string;
}

export interface BranchCashCollectionAuditItem {
  id: string;
  action: string;
  status: BranchCashCollectionStatus;
  performedByUserId: string;
  performedByName: string;
  performedByRole: UserRole;
  timestamp: string;
  notes?: string;
}

export interface SupervisorCashReceiveEntry {
  id: string;
  receiveRefNumber: string; // e.g. SRV-2026-0001
  collectionId: string;
  closingRefNumber: string;
  closingDate: string;
  branchId: string;
  branchName: string;
  salesmanName: string;
  driverId?: string;
  driverName: string;
  supervisorId: string;
  supervisorName: string;
  expectedAmount: number;
  receivedAmount: number;
  cashDifference: number;
  differenceReason?: string;
  paymentMode: 'cash' | 'cheque' | 'bank_transfer';
  chequeNumber?: string;
  remarks?: string;
  handoverBatchId?: string;
  receivedAt: string;
  receivedDate: string; // YYYY-MM-DD
  receivedTime: string;
  voucherId?: string;
  voucherNumber?: string;
}

export interface BranchCashCollection {
  id: string;
  closingRecordId: string;
  closingRefNumber: string; // CC-YYYY-XXXX
  collectionRefNumber?: string; // DCR-YYYY-XXXX
  branchId: string;
  branchName: string;
  branchShopName?: string;
  branchShopNameAr?: string;
  storeName?: string;
  closingDate: string; // YYYY-MM-DD
  closingTime: string;
  salesmanId?: string;
  salesmanName: string;
  closingAmount: number;
  previousPendingAmount: number;
  driverId?: string;
  driverName?: string;
  driverReceivedAmount: number;
  remainingPendingAmount: number;
  partialCollections: PartialDriverCollectionEntry[];
  handoverTargetSupervisorId?: string;
  handoverTargetSupervisorName?: string;
  handoverRequestedAt?: string;
  handoverNotes?: string;
  pendingHandoverAmount?: number;
  activeHandoverBatchId?: string;
  handoverBatchCounter?: number;
  supervisorId?: string;
  supervisorName?: string;
  supervisorReceivedAmount: number;
  supervisorReceipts?: SupervisorCashReceiveEntry[];
  cashDifference: number;
  differenceReason?: string;
  supervisorConfirmedAt?: string;
  voucherId?: string;
  voucherNumber?: string;
  voucherIds?: string[];
  status: BranchCashCollectionStatus;
  // Optional Daily Cash Closing breakdown snapshot so Driver & Supervisor always see Cash / ATM / DP / Credit / Total
  totalSalesAmount?: number;
  cashSalesAmount?: number;
  expectedCashAmount?: number;
  atmGrossAmount?: number;
  atmNetAmount?: number;
  atmFeeAmount?: number;
  bankTransferAmount?: number;
  customerDuesAmount?: number;
  creditSalesAmount?: number;
  cashReturnAmount?: number;
  cashExpensesAmount?: number;
  teaExpensesAmount?: number;
  remarks?: string;
  editHistory: RecordEditHistoryEntry[];
  cancelInfo?: RecordCancelInfo;
  auditTrail: BranchCashCollectionAuditItem[];
  createdAt: string;
  updatedAt: string;
}

export interface DailyCashVoucher {
  id: string;
  voucherNumber: string; // CV-YYYY-XXXX (unique per voucher)
  receiptBookNumber?: string; // Numeric sequential receipt number e.g. 14736
  voucherDate: string; // YYYY-MM-DD
  voucherTime: string;
  branchId: string;
  branchName: string;
  branchShopName?: string;
  branchShopNameAr?: string;
  branchAddress?: string;
  branchAddressAr?: string;
  branchPhone?: string;
  branchCrNumber?: string;
  branchLogoUrl?: string;
  storeName?: string;
  closingRecordId?: string;
  closingRefNumber?: string;
  collectionId: string; // Linked BranchCashCollection record (primary / first included collection)
  handoverBatchId?: string; // Deterministic idempotency key per handover/closing batch to prevent duplicate vouchers
  collectionRefNumber?: string;
  isBranchClosingVoucher?: boolean;
  includedCollectionIds?: string[];
  includedReceiveEntryIds?: string[];
  includedReceiveDetails?: Array<{
    receiveRefNumber: string;
    closingRefNumber: string;
    closingDate: string;
    receivedDate: string;
    salesmanName: string;
    driverName: string;
    amount: number;
    paymentMode: string;
    remarks?: string;
  }>;
  salesmanName: string;
  driverId?: string;
  driverName: string;
  supervisorId: string;
  supervisorName: string;
  receivedFromLabel?: string;
  cashClosingAmount: number;
  driverReceivedAmount: number;
  supervisorReceivedAmount: number;
  previousPendingAmount: number;
  remainingAmount: number;
  cashDifference: number;
  differenceReason?: string;
  paymentMode: 'cash' | 'cheque' | 'bank_transfer';
  chequeNumber?: string;
  chequeDate?: string;
  drawnOn?: string;
  inSettlementOf: string;
  remarks?: string;
  approvalStatus: 'approved' | 'pending' | 'cancelled';
  confirmedBy: string;
  confirmedById: string;
  confirmedAt: string;
  editHistory: RecordEditHistoryEntry[];
  cancelInfo?: RecordCancelInfo;
  createdAt: string;
  updatedAt: string;
}

export interface StoreAccount {
  id: string;
  branchId: string; // 'ALL' for company-wide store account or specific branchId
  branchName?: string;
  storeName: string;
  storeNameAr?: string;
  contactPerson?: string;
  phone?: string;
  address?: string;
  crNumber?: string;
  openingBalance: number; // Positive = payable to store
  isMainStore?: boolean;
  isActive: boolean;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoreReceiptAttachmentMeta {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  uploadedAt: string;
  documentId?: string;
  previewDataUrl?: string; // Small compressed thumbnail only (< 120KB)
}

export interface StorePaymentEntry {
  id: string;
  paymentNumber: string; // STP-YYYY-XXXX
  storeAccountId: string;
  storeName: string;
  branchId: string;
  branchName: string;
  paymentDate: string; // YYYY-MM-DD
  amount: number;
  paymentMethod: 'cash' | 'bank_transfer' | 'cheque' | 'card';
  referenceNumber?: string;
  receiptNumber?: string;
  notes?: string;
  attachment?: StoreReceiptAttachmentMeta;
  status: 'completed' | 'cancelled';
  isReversal?: boolean;
  reversalOfId?: string;
  linkedPurchaseBillId?: string;
  createdByUserId: string;
  createdByName: string;
  createdByRole: UserRole;
  editHistory: RecordEditHistoryEntry[];
  cancelInfo?: RecordCancelInfo;
  createdAt: string;
  updatedAt: string;
}

export interface StorePurchaseBillItem {
  id: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface StorePurchaseBill {
  id: string;
  billRefNumber: string; // SPB-YYYY-XXXX
  storeAccountId: string;
  storeName: string;
  branchId: string;
  branchName: string;
  invoiceNumber: string;
  purchaseDate: string; // YYYY-MM-DD
  items: StorePurchaseBillItem[];
  totalQuantity: number;
  billAmount: number;
  paidAmount: number;
  remainingBalance: number;
  notes?: string;
  attachment?: StoreReceiptAttachmentMeta;
  status: 'active' | 'cancelled';
  isReversal?: boolean;
  reversalOfId?: string;
  createdByUserId: string;
  createdByName: string;
  createdByRole: UserRole;
  editHistory: RecordEditHistoryEntry[];
  cancelInfo?: RecordCancelInfo;
  createdAt: string;
  updatedAt: string;
}

export type StoreSettlementPeriodType = 'weekly' | 'monthly';

export interface StoreSettlementRecord {
  id: string;
  settlementNumber: string; // STL-W-YYYY-XXXX or STL-M-YYYY-XXXX
  periodType: StoreSettlementPeriodType;
  storeAccountId: string;
  storeName: string;
  branchId: string;
  branchName: string;
  periodStart: string; // YYYY-MM-DD
  periodEnd: string; // YYYY-MM-DD
  openingBalance: number;
  periodCashCollection: number; // Driver collected in period (informational, NOT deducted from store payable)
  supervisorReceivedCash: number; // Supervisor received in period (informational, NOT deducted from store payable)
  actualStorePayments: number; // Real payments made to store in period
  periodPurchaseBills: number; // Real store purchase bills in period
  previousOutstanding: number;
  currentOutstanding: number; // openingBalance + periodPurchaseBills - actualStorePayments
  storeReceiptNumber?: string;
  storeReceiptAmount?: number;
  receiptDifference: number; // (storeReceiptAmount ?? actualStorePayments) - actualStorePayments
  differenceRemarks?: string;
  attachment?: StoreReceiptAttachmentMeta;
  voucherNumbers: string[];
  status: 'draft' | 'settled' | 'discrepancy' | 'cancelled';
  settledByUserId: string;
  settledByName: string;
  settledAt: string;
  editHistory: RecordEditHistoryEntry[];
  cancelInfo?: RecordCancelInfo;
  createdAt: string;
  updatedAt: string;
}

export type PortalActivityEventType =
  | 'daily_cash_closing'
  | 'driver_cash_collected'
  | 'driver_handover_requested'
  | 'supervisor_cash_confirmed'
  | 'auto_voucher_generated'
  | 'store_payment_recorded'
  | 'store_purchase_recorded'
  | 'store_settlement_saved'
  | 'stock_difference_detected'
  | 'record_edited'
  | 'record_cancelled'
  | 'approval_updated';

export interface PortalActivityLog {
  id: string;
  eventType: PortalActivityEventType;
  portal: 'erp' | 'supervisor' | 'driver' | 'store';
  branchId: string;
  branchName: string;
  referenceId?: string;
  referenceNumber?: string;
  title: string;
  description: string;
  amount?: number;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  timestamp: string;
}




