import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import {
  canAuthorizeLossOrCorrection,
  canModifySettingSection,
  isAdminRole,
} from '../security';
import {
  DEFAULT_ZEBRA_GC420T_CONFIG,
  ZebraGC420tConfig,
  zebraConfigStore,
} from '../zebraConfigService';
import {
  buildZebraConfigZpl,
  buildZebraPrintMethodSwitchZpl,
  getPrintMethodZpl,
  resolveThermalMonochromeThreshold,
} from '../zebraPrinterEngine';
import {
  DEFAULT_BARCODE_PRINTER_PROFILE,
  mergeBarcodeProfileIntoZebraConfig,
  printerProfileStore,
} from '../printerProfileService';
import { createZip, extractJsonTextFromZip, readZipStoredEntries } from '../../utils/zipStore';
import {
  buildProtectedDailyExcelBackup,
  readFullDataFromWorkbook,
} from '../dailyExcelBackupService';
import {
  buildFullBackupZipBytes,
  buildZipBackupFileName,
} from '../localFolderBackup';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('All Admin Permissions + Live Zebra Direct Thermal (^MTD) / Thermal Transfer (^MTT) + Merged ZIP Fixes', () => {
  beforeEach(() => {
    try {
      window.localStorage.clear();
    } catch {
      // Ignore in non-browser environment
    }
  });

  it('grants all Admin roles (super_admin, owner, branch_admin, admin) modification access to Barcode, Thermal Printer, Invoice & standard Admin settings while protecting Super-Admin-only sections', () => {
    expect(isAdminRole('super_admin')).toBe(true);
    expect(isAdminRole('owner')).toBe(true);
    expect(isAdminRole('branch_admin')).toBe(true);
    expect(isAdminRole('admin')).toBe(true);
    expect(isAdminRole('salesman')).toBe(false);
    expect(isAdminRole('supervisor')).toBe(false);

    expect(canAuthorizeLossOrCorrection('branch_admin')).toBe(true);
    expect(canAuthorizeLossOrCorrection('admin')).toBe(true);
    expect(canAuthorizeLossOrCorrection('salesman')).toBe(false);

    const adminEditableSections = [
      'barcode',
      'thermal_printer',
      'invoice_printing',
      'general',
      'company_profile',
      'product',
      'purchase',
      'sales_billing',
      'currency',
      'language',
      'notification',
      'stock',
      'return',
      'cash_payment',
      'staff_salary',
      'backup_restore',
      'branch_settings',
      'user_role',
      'recharge_lines',
      'desktop_updates',
      'appearance',
    ] as const;

    for (const role of ['super_admin', 'owner', 'branch_admin', 'admin' as any]) {
      for (const sec of adminEditableSections) {
        expect(canModifySettingSection(role, sec)).toBe(true);
      }
    }

    // Super-Admin-only sections remain restricted for branch_admin
    for (const superSec of ['price_code', 'profit_loss', 'security', 'data_migration'] as const) {
      expect(canModifySettingSection('super_admin', superSec)).toBe(true);
      expect(canModifySettingSection('owner', superSec)).toBe(true);
      expect(canModifySettingSection('branch_admin', superSec)).toBe(false);
    }

    // Non-admin staff stay blocked from Barcode, Printer & Admin sections (only appearance allowed for staff, none for read-only supervisor)
    expect(canModifySettingSection('salesman', 'barcode')).toBe(false);
    expect(canModifySettingSection('salesman', 'thermal_printer')).toBe(false);
    expect(canModifySettingSection('salesman', 'general')).toBe(false);
    expect(canModifySettingSection('salesman', 'appearance')).toBe(true);
    expect(canModifySettingSection('supervisor', 'barcode')).toBe(false);
    expect(canModifySettingSection('supervisor', 'appearance')).toBe(false);
  });

  it('emits ^MTD for Direct Thermal and ^MTT for Thermal Transfer with ~JA & ^JUS NVRAM save and distinct monochrome calibration', () => {
    const dtCfg: ZebraGC420tConfig = { ...DEFAULT_ZEBRA_GC420T_CONFIG, printMethod: 'DIRECT_THERMAL' };
    const ttCfg: ZebraGC420tConfig = { ...DEFAULT_ZEBRA_GC420T_CONFIG, printMethod: 'THERMAL_TRANSFER' };

    expect(getPrintMethodZpl('DIRECT_THERMAL')).toBe('^MTD');
    expect(getPrintMethodZpl('THERMAL_TRANSFER')).toBe('^MTT');

    const dtSwitch = buildZebraPrintMethodSwitchZpl(dtCfg, true);
    expect(dtSwitch).toContain('~JA');
    expect(dtSwitch).toContain('^MTD');
    expect(dtSwitch).not.toContain('^MTT');
    expect(dtSwitch).toContain('^JUS');

    const ttSwitch = buildZebraPrintMethodSwitchZpl(ttCfg, true);
    expect(ttSwitch).toContain('~JA');
    expect(ttSwitch).toContain('^MTT');
    expect(ttSwitch).not.toContain('^MTD');
    expect(ttSwitch).toContain('^JUS');

    expect(buildZebraConfigZpl(ttCfg, false)).toContain('^MTT');
    expect(resolveThermalMonochromeThreshold(3, 'THERMAL_TRANSFER')).toBeLessThan(
      resolveThermalMonochromeThreshold(3, 'DIRECT_THERMAL')
    );
  });

  it('preserves and merges printMethod & media settings from BarcodePrinterProfile and branch config into ZebraGC420tConfig', async () => {
    const resolvedFromBranch = printerProfileStore.resolveBarcodeProfile('branch-tt-test', {
      printerName: 'Zebra GC420t',
      printMethod: 'THERMAL_TRANSFER',
      mediaType: 'BLACK_MARK',
      gapMarkHeight: 0.16,
      cutterMode: 'AFTER_EACH_LABEL',
    });

    expect(resolvedFromBranch.profile.printMethod).toBe('THERMAL_TRANSFER');
    expect(resolvedFromBranch.profile.mediaType).toBe('BLACK_MARK');
    expect(resolvedFromBranch.profile.gapMarkHeight).toBe(0.16);
    expect(resolvedFromBranch.profile.cutterMode).toBe('AFTER_EACH_LABEL');

    const merged = mergeBarcodeProfileIntoZebraConfig(
      DEFAULT_ZEBRA_GC420T_CONFIG,
      {
        ...DEFAULT_BARCODE_PRINTER_PROFILE,
        printMethod: 'THERMAL_TRANSFER',
        mediaType: 'BLACK_MARK',
      },
      'device'
    );
    expect(merged.printMethod).toBe('THERMAL_TRANSFER');
    expect(merged.mediaType).toBe('BLACK_MARK');

    // Local device override from zebraConfigStore works immediately
    zebraConfigStore.saveDeviceMedia({ printMethod: 'THERMAL_TRANSFER' });
    expect(zebraConfigStore.getSnapshot().printMethod).toBe('THERMAL_TRANSFER');
    zebraConfigStore.saveDeviceMedia({ printMethod: 'DIRECT_THERMAL' });
    expect(zebraConfigStore.getSnapshot().printMethod).toBe('DIRECT_THERMAL');
  });

  it('removes hardcoded fake Direct Thermal toast and wires live applyZebraPrintMethodToHardware across Barcode, Sticker, Branch & Printer Profile UIs', () => {
    const stickerSrc = readProjectFile('src/components/UnifiedBarcodeSticker.tsx');
    expect(stickerSrc).not.toContain(
      'Zebra GC420t media settings saved (Direct Thermal · Label with Gaps · 0.12 · Cutter Never).'
    );
    expect(stickerSrc).toContain('applyZebraPrintMethodToHardware');
    expect(stickerSrc).toContain('data-print-method=');

    const barcodeMgrSrc = readProjectFile('src/components/BarcodeManagerView.tsx');
    expect(barcodeMgrSrc).toContain('handleSwitchPrintMethod');
    expect(barcodeMgrSrc).toContain('applyZebraPrintMethodToHardware');
    expect(barcodeMgrSrc).toContain('downloadZplFile');

    const branchMgrSrc = readProjectFile('src/components/BranchManagementView.tsx');
    expect(branchMgrSrc).toContain('applyZebraPrintMethodToHardware');
    expect(branchMgrSrc).toContain('printMethod: printerBranchTarget.barcodePrinterConfig.printMethod');

    const widgetsSrc = readProjectFile('src/components/PrinterProfileWidgets.tsx');
    expect(widgetsSrc).toContain('applyZebraPrintMethodToHardware');
    expect(widgetsSrc).toContain('Zebra Print Mode (Direct Thermal vs Thermal Transfer)');
  });

  it('verifies merged ZIP store, full-data Excel round-trip (without passwords), and Windows PowerControls safety bridge', async () => {
    const zipBytes = createZip([
      { name: 'hello.txt', data: new TextEncoder().encode('MY ERP SHOP') },
    ]);
    // Standard PK\x03\x04 local file header + PK\x05\x06 EOCD signature
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);
    expect(zipBytes[2]).toBe(0x03);
    expect(zipBytes[3]).toBe(0x04);

    const sampleSnapshot = JSON.stringify({
      branches: [{ id: 'b1', name: 'Main Branch', branchCode: 'MB' }],
      employees: [
        {
          id: 'emp1',
          name: 'Admin',
          role: 'branch_admin',
          password: 'secret-password',
          pin: '9999',
        },
      ],
      mobilePhones: [],
      watches: [],
    });

    const artifact = await buildProtectedDailyExcelBackup(sampleSnapshot, { trigger: 'manual' });
    const wb = XLSX.read(artifact.bytes, { type: 'array' });
    const extractedJson = await readFullDataFromWorkbook(wb);
    expect(extractedJson).toBeTruthy();
    const parsed = JSON.parse(extractedJson!);
    expect(parsed.branches[0].name).toBe('Main Branch');
    expect(parsed.employees[0].password).toBeUndefined();
    expect(parsed.employees[0].pin).toBeUndefined();

    const electronMainSrc = readProjectFile('electron/main.cjs');
    expect(electronMainSrc).toContain("ipcMain.handle('erp:power'");
    expect(electronMainSrc).toContain('latest-auto-backup.json');
  });

  it('packs Exit and Local Backups as .zip (database.json + .xlsx), round-trips ZIP restore, and exposes PC Power ON/OFF switch in Settings, Login & Sidebar', async () => {
    const exitFileName = buildZipBackupFileName('MY_ERP_SHOP_ExitBackup');
    expect(exitFileName.startsWith('MY_ERP_SHOP_ExitBackup_')).toBe(true);
    expect(exitFileName.endsWith('.zip')).toBe(true);

    const sampleSnapshot = JSON.stringify({
      branches: [{ id: 'b1', name: 'Main Branch', branchCode: 'MB' }],
      employees: [{ id: 'emp1', name: 'Owner', role: 'owner' }],
      mobilePhones: [{ id: 'm1', brand: 'Apple', model: 'iPhone 15', quantity: 2 }],
    });

    const { zipBytes, excelIncluded } = await buildFullBackupZipBytes(sampleSnapshot, { trigger: 'exit' });
    expect(excelIncluded).toBe(true);
    expect(zipBytes[0]).toBe(0x50);
    expect(zipBytes[1]).toBe(0x4b);

    const entries = readZipStoredEntries(zipBytes);
    const names = entries.map((e) => e.name);
    expect(names).toContain('database.json');
    expect(names.some((n) => n.endsWith('.xlsx'))).toBe(true);

    const restoredJson = extractJsonTextFromZip(zipBytes);
    expect(restoredJson).toBe(sampleSnapshot);

    // App.tsx Exit Backup uses ZIP (not raw .json) and does NOT render PowerControls inside Sidebar or as overlapping overlay
    const appSrc = readProjectFile('src/App.tsx');
    expect(appSrc).toContain("buildZipBackupFileName('MY_ERP_SHOP_ExitBackup')");
    expect(appSrc).toContain('writeZipBackupToLocalFolder');
    expect(appSrc).not.toContain('<PowerControls');

    // LoginScreen.tsx renders compact inline PowerControls cleanly inside footer right side
    const loginSrc = readProjectFile('src/components/LoginScreen.tsx');
    expect(loginSrc).toContain('erpStore.settings.powerButtonsEnabled !== false && <PowerControls inline />');

    // SettingsView.tsx exposes instant-save PC Power Controls ToggleRow in both General & Backup tabs and saves/restores ZIP
    const settingsSrc = readProjectFile('src/components/SettingsView.tsx');
    expect(settingsSrc).toContain('handleTogglePowerButtons');
    expect(settingsSrc.split("PC Power Controls (Shutdown & Restart Buttons)").length - 1).toBeGreaterThanOrEqual(2);
    expect(settingsSrc).toContain('writeZipBackupToLocalFolder');
    expect(settingsSrc).toContain('accept=".zip,.json"');
    expect(settingsSrc).toContain('extractJsonTextFromZip');

    // AuditLogsView.tsx saves/restores ZIP too
    const auditSrc = readProjectFile('src/components/AuditLogsView.tsx');
    expect(auditSrc).toContain('writeZipBackupToLocalFolder');
    expect(auditSrc).toContain('accept=".zip,.json"');
    expect(auditSrc).toContain('extractJsonTextFromZip');
  });

  it('restores automatic Windows/Browser Zebra driver fallback for local USB/WebUSB after port change while keeping LAN/Wi-Fi TCP blocked on failure', async () => {
    const { printBarcodeBatchWithZebraFallback } = await import('../../components/UnifiedBarcodeSticker');
    let fallbackCalled = false;
    const res = await printBarcodeBatchWithZebraFallback({
      entries: [
        {
          item: {
            branchName: 'MAGIC PHONE',
            nameEn: 'Samsung A17 5g',
            barcode: '629104294069',
            priceCode: 'PDR',
            sellingPrice: 650,
            currency: 'QAR',
          },
          copies: 2,
        },
      ],
      cfg: {
        ...DEFAULT_ZEBRA_GC420T_CONFIG,
        connectionType: 'webusb',
      },
      fallbackContainerEl: null,
      jobTitle: 'USB-Port-Change-Fallback-Test',
      printerName: 'Zebra GC420t',
      onFallbackPrint: () => {
        fallbackCalled = true;
      },
    });
    expect(res.mode).toBe('browser_fallback');
    expect(res.totalLabels).toBe(2);
    expect(fallbackCalled).toBe(true);

    const engineSrc = readProjectFile('src/services/zebraPrinterEngine.ts');
    expect(engineSrc).toContain('tryAutoReconnectWebUsb');
    expect(engineSrc).toContain('sendRawWindowsUsb');
  });

  it('sends real raw ZPL (^MTD / ^MTT) directly through Windows EXE Raw USB Spooler (winspool.drv) and resolves Zebra printers safely', async () => {
    const winRawMod = await import('../../../electron/windowsRawPrinter.cjs');
    const resolveFn = winRawMod.resolveInstalledZebraPrinterName || winRawMod.default?.resolveInstalledZebraPrinterName;
    expect(typeof resolveFn).toBe('function');

    const installed = [
      { name: 'EPSON TM-U220 Receipt', displayName: 'EPSON TM-U220 Receipt' },
      { name: 'HP LaserJet A4', displayName: 'HP LaserJet A4' },
      { name: 'ZDesigner GC420t', displayName: 'ZDesigner GC420t' },
    ];
    expect(resolveFn(installed, '')).toBe('ZDesigner GC420t');
    expect(resolveFn(installed, 'Zebra GC420t')).toBe('ZDesigner GC420t');
    // Never picks Epson receipt or HP A4 if no Zebra printer is installed
    expect(resolveFn(installed.slice(0, 2), '')).toBe('');

    // Verify Electron main & preload wire erp:printer:send-raw-usb -> sendRawWindowsUsb
    const electronMainSrc = readProjectFile('electron/main.cjs');
    const electronPreloadSrc = readProjectFile('electron/preload.cjs');
    expect(electronMainSrc).toContain("ipcMain.handle('erp:printer:send-raw-usb'");
    expect(electronPreloadSrc).toContain("ipcRenderer.invoke('erp:printer:send-raw-usb'");

    // Simulate Windows EXE runtime sending Direct Thermal (^MTD) & Thermal Transfer (^MTT) over sendRawWindowsUsb
    const capturedJobs: { printerName?: string; dataText?: string }[] = [];
    const hadWindow = typeof (globalThis as any).window !== 'undefined';
    const prevWindow = (globalThis as any).window;
    const prevBridge = hadWindow ? (globalThis as any).window.myErpDesktop : undefined;
    if (!hadWindow) {
      (globalThis as any).window = { setTimeout, clearTimeout };
    }
    (globalThis as any).window.myErpDesktop = {
      isDesktop: true,
      printer: {
        listSystemPrinters: async () => ({ ok: true, printers: installed }),
        sendRawWindowsUsb: async (opts: any) => {
          capturedJobs.push(opts);
          return { ok: true, printerName: 'ZDesigner GC420t', bytesWritten: String(opts?.dataText || '').length };
        },
      },
    };
    try {
      const { applyZebraPrintMethodToHardware, zebraPrinterTransport } = await import('../zebraPrinterEngine');
      const det = await zebraPrinterTransport.detectBrowserPrint(true);
      expect(det.available).toBe(true);
      expect(det.device?.uid).toBe('ZDesigner GC420t');

      const dtRes = await applyZebraPrintMethodToHardware({
        ...DEFAULT_ZEBRA_GC420T_CONFIG,
        printMethod: 'DIRECT_THERMAL',
      });
      expect(dtRes.sent).toBe(true);
      expect(dtRes.transport).toBe('windows_raw_usb');
      expect(capturedJobs[0].dataText).toContain('^MTD');
      expect(capturedJobs[0].dataText).toContain('^JUS');

      const ttRes = await applyZebraPrintMethodToHardware({
        ...DEFAULT_ZEBRA_GC420T_CONFIG,
        printMethod: 'THERMAL_TRANSFER',
      });
      expect(ttRes.sent).toBe(true);
      expect(ttRes.transport).toBe('windows_raw_usb');
      expect(capturedJobs[1].dataText).toContain('^MTT');
      expect(capturedJobs[1].dataText).toContain('^JUS');
    } finally {
      if (!hadWindow) {
        delete (globalThis as any).window;
      } else {
        (globalThis as any).window = prevWindow;
        (globalThis as any).window.myErpDesktop = prevBridge;
      }
    }
  });

  it('persists exact Barcode Darkness via saveDarkness without reverting to 18 and renders - / + / Save across Purchase, Quick & Stock Master modals', async () => {
    const res = await zebraConfigStore.saveDarkness(10);
    expect(res.darkness).toBe(10);
    expect(zebraConfigStore.getSnapshot().darkness).toBe(10);

    const resLow = await zebraConfigStore.saveDarkness(6);
    expect(resLow.darkness).toBe(6);
    expect(zebraConfigStore.getSnapshot().darkness).toBe(6);

    // Clamps cleanly within 0..30
    const resMax = await zebraConfigStore.saveDarkness(99);
    expect(resMax.darkness).toBe(30);
    const resMin = await zebraConfigStore.saveDarkness(-5);
    expect(resMin.darkness).toBe(0);

    const purchaseSrc = readProjectFile('src/components/PurchaseManagementView.tsx');
    expect(purchaseSrc).toContain('<BarcodeDarknessControl');

    const stockModalSrc = readProjectFile('src/components/StockMasterBatchBarcodeModal.tsx');
    expect(stockModalSrc).toContain('<BarcodeDarknessControl');

    const stickerSrc = readProjectFile('src/components/UnifiedBarcodeSticker.tsx');
    expect(stickerSrc).toContain('export const BarcodeDarknessControl');
    expect(stickerSrc).toContain('zebraConfigStore.saveDarkness');
  });

  it('strictly enforces Super Admin permissions for Barcode print module (barcode_mgmt) like purchase_management', async () => {
    const appSrc = readProjectFile('src/App.tsx');
    const dashSrc = readProjectFile('src/components/DashboardView.tsx');
    const empSrc = readProjectFile('src/components/EmployeeManagementView.tsx');
    const mobDashSrc = readProjectFile('src/components/mobile/MobileDashboardView.tsx');
    const mobShellSrc = readProjectFile('src/components/mobile/MobileAppShell.tsx');

    // No hardcoded non-driver bypasses exist in App.tsx or DashboardView.tsx
    expect(appSrc).not.toContain("if (moduleId === 'barcode_mgmt' && currentUser.role !== 'driver')");
    expect(dashSrc).not.toContain("if (modId === 'barcode_mgmt' && currentUser.role !== 'driver') return true;");

    // Barcode module is registered in desktop navigation and guarded by canAccess
    expect(appSrc).toContain("{ id: 'barcode_mgmt', label: tr.nav.barcode_mgmt, icon: Barcode }");
    expect(appSrc).toContain("'barcode_mgmt',");

    // Desktop Dashboard & Quick Functions include Barcode guarded by canOpenModule
    expect(dashSrc).toContain("{ id: 'barcode_mgmt', label: t('Barcode')");
    expect(dashSrc).toContain("canOpenModule('barcode_mgmt')");

    // Mobile Dashboard & Mobile More drawer expose Barcode via canAccess
    expect(mobDashSrc).toContain("onClick: () => onNavigate('barcode_mgmt')");
    expect(mobDashSrc).toContain("visible: canAccess('barcode_mgmt')");
    expect(mobShellSrc).toContain("{ id: 'barcode_mgmt', label: t('Barcode')");

    // Employee presets and module selection list include barcode_mgmt
    expect(empSrc).toContain("'barcode_mgmt'");

    const { erpStore } = await import('../erpStore');

    // 1. When Super Admin turns Barcode permission ON in allowedModules -> access granted
    const salesmanWithBarcode: any = {
      id: 'emp-salesman-withbc',
      name: 'Salesman With Barcode',
      role: 'salesman',
      branchId: 'br-main',
      allowedModules: ['dashboard', 'sales_billing', 'barcode_mgmt'],
      status: 'active',
    };
    expect(erpStore.getEffectiveModuleAccess(salesmanWithBarcode, 'barcode_mgmt', 'view')).toBe(true);

    // 2. When Super Admin turns Barcode permission OFF (omits from allowedModules) -> access denied
    const salesmanNoBarcode: any = {
      id: 'emp-salesman-nobc',
      name: 'Salesman Without Barcode',
      role: 'salesman',
      branchId: 'br-main',
      allowedModules: ['dashboard', 'sales_billing'],
      status: 'active',
    };
    expect(erpStore.getEffectiveModuleAccess(salesmanNoBarcode, 'barcode_mgmt', 'view')).toBe(false);
    expect(erpStore.getEffectiveModuleAccess(salesmanNoBarcode, 'barcode_mgmt', 'print')).toBe(false);

    // 3. Branch Admin without barcode in allowedModules -> access denied
    const branchAdminNoBarcode: any = {
      id: 'emp-admin-nobc',
      name: 'Branch Admin Test',
      role: 'admin',
      branchId: 'br-main',
      allowedModules: ['dashboard'],
      status: 'active',
    };
    expect(erpStore.getEffectiveModuleAccess(branchAdminNoBarcode, 'barcode_mgmt', 'view')).toBe(false);

    // 4. Super Admin always has full access regardless of allowedModules
    const superAdminUser: any = {
      id: 'emp-super',
      name: 'Super Admin',
      role: 'super_admin',
      branchId: 'ALL',
      allowedModules: [],
      status: 'active',
    };
    expect(erpStore.getEffectiveModuleAccess(superAdminUser, 'barcode_mgmt', 'view')).toBe(true);
    expect(erpStore.getEffectiveModuleAccess(superAdminUser, 'barcode_mgmt', 'print')).toBe(true);

    // 5. Driver never has barcode access
    const driverUser: any = {
      id: 'emp-driver',
      name: 'Driver Test',
      role: 'driver',
      branchId: 'ALL',
      allowedModules: ['dashboard', 'driver_collection'],
      status: 'active',
    };
    expect(erpStore.getEffectiveModuleAccess(driverUser, 'barcode_mgmt', 'view')).toBe(false);
  });

  it('locks BarcodeManagerView into a compact single-screen full-display desktop layout without outer page scroll', () => {
    const appSrc = readProjectFile('src/App.tsx');
    const barcodeMgrSrc = readProjectFile('src/components/BarcodeManagerView.tsx');

    // App.tsx puts barcode_mgmt in FULLSCREEN_MODULES and lockDesktopPosViewport
    expect(appSrc).toMatch(/FULLSCREEN_MODULES[\s\S]*?'barcode_mgmt'/);
    expect(appSrc).toContain("const isBarcodeMgmtModule = activeModule === 'barcode_mgmt';");
    expect(appSrc).toContain('(isBarcodeMgmtModule && viewportSize.width >= 768 && viewportSize.height >= 540)');

    // BarcodeManagerView locks root to h-full min-h-0 flex-col overflow-hidden and table container to flex-1 min-h-0
    expect(barcodeMgrSrc).toContain('className="h-full min-h-0 flex flex-col gap-1.5 overflow-hidden"');
    expect(barcodeMgrSrc).toContain('className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2 overflow-y-auto lg:overflow-hidden no-print"');
    expect(barcodeMgrSrc).toContain('className="h-[260px] lg:h-auto lg:flex-1 lg:min-h-0 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 overflow-auto"');
    expect(barcodeMgrSrc).toContain('sticky right-0 z-20');

    // Barcode Setup separates Dimensions (5 cols) from Print Quality (12 cols with col-span-6 min-w-0 for Darkness slider)
    expect(barcodeMgrSrc).not.toContain('lg:grid-cols-8');
    expect(barcodeMgrSrc).toContain('grid-cols-1 sm:grid-cols-12 gap-2.5 items-end');
    expect(barcodeMgrSrc).toContain('sm:col-span-6 min-w-0');

    // Barcode Setup tab uses a two-column split with an always-visible Live Barcode Preview sidebar
    expect(barcodeMgrSrc).toContain('data-testid="barcode-setup-split-layout"');
    expect(barcodeMgrSrc).toContain('data-testid="barcode-setup-live-preview"');
    expect(barcodeMgrSrc).toContain('setupPreviewStickerItem');
    expect(barcodeMgrSrc).toContain("t('Live Barcode Preview')");
  });
});




