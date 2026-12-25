import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { erpStore } from '../erpStore';
import {
  buildEpsonTmU220VoucherText,
  resolveSupervisorStoreHeader,
} from '../supervisorDriverStoreService';
import { translatePortal } from '../../i18n/portalTranslations';
import { translateUi } from '../../i18n/LanguageContext';
import type { DailyCashVoucher, ShopSettings } from '../../types/erp';

const ROOT = process.cwd();
const LOGIN_SRC = fs.readFileSync(path.join(ROOT, 'src', 'components', 'LoginScreen.tsx'), 'utf8');
const PORTAL_SRC = fs.readFileSync(path.join(ROOT, 'src', 'components', 'SupervisorStorePortalView.tsx'), 'utf8');
const VOUCHER_SRC = fs.readFileSync(path.join(ROOT, 'src', 'components', 'OfficialCashVoucherModal.tsx'), 'utf8');

const sampleVoucher: DailyCashVoucher = {
  id: 'v-test-1',
  collectionId: 'col-test-1',
  voucherNumber: 'VCH-2026-0001',
  receiptBookNumber: '1001',
  voucherDate: '2026-12-16',
  voucherTime: '14:30',
  branchId: 'br-sahaniya-1',
  branchName: 'MAGIC PHONE-SAHANIYA 1',
  branchShopName: 'MAGIC PHONE-SAHANIYA 1',
  branchShopNameAr: 'ماجيك فون - الشحانية 1',
  branchPhone: '+97411111111',
  branchAddress: 'SAHANIYA STREET',
  branchCrNumber: 'BR-CR-001',
  salesmanName: 'Salesman A',
  driverName: 'Driver B',
  supervisorId: 'sup-1',
  supervisorName: 'Jahagir',
  cashClosingAmount: 1500,
  driverReceivedAmount: 1500,
  supervisorReceivedAmount: 1500,
  previousPendingAmount: 0,
  remainingAmount: 0,
  cashDifference: 0,
  paymentMode: 'cash',
  inSettlementOf: 'Daily Cash Closing',
  approvalStatus: 'approved',
  confirmedById: 'sup-1',
  confirmedBy: 'Jahagir',
  confirmedAt: '2026-12-16T14:30:00Z',
  editHistory: [],
  createdAt: '2026-12-16T14:30:00Z',
  updatedAt: '2026-12-16T14:30:00Z',
};

describe('Store & Supervisor Portal — Store Profile Branding, Logo & Naming', () => {
  const originalSettings: ShopSettings = { ...erpStore.settings };

  afterEach(() => {
    erpStore.settings = { ...originalSettings };
  });

  it('allows Supervisor and Admin to safely save Store Profile branding without touching other ERP settings, and blocks salesman/driver', () => {
    const prevTax = erpStore.settings.taxRatePercent;
    const logoDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    erpStore.updateSupervisorStoreProfile(
      {
        supervisorStoreNameEn: 'AL NOOR MAIN STORE',
        supervisorStoreNameAr: 'النور المخزن الرئيسي',
        supervisorStoreSubtitleEn: 'Wholesale Mobiles & Electronics',
        supervisorStoreSubtitleAr: 'تجارة الهواتف بالجملة',
        supervisorStoreDivisionEn: 'Main Store & Cash Office',
        supervisorStoreDivisionAr: 'مكتب المخزن الرئيسي',
        supervisorStorePhone: '+97455551234',
        supervisorBillAddress: 'Doha Central Warehouse',
        supervisorStoreCrNumber: 'CR-998877',
        supervisorStoreLogoUrl: logoDataUrl,
        supervisorDefaultName: 'Jahagir Alam',
      },
      'Jahagir',
      'supervisor',
    );

    expect(erpStore.settings.supervisorStoreNameEn).toBe('AL NOOR MAIN STORE');
    expect(erpStore.settings.supervisorStoreNameAr).toBe('النور المخزن الرئيسي');
    expect(erpStore.settings.supervisorStorePhone).toBe('+97455551234');
    expect(erpStore.settings.supervisorBillAddress).toBe('Doha Central Warehouse');
    expect(erpStore.settings.supervisorStoreCrNumber).toBe('CR-998877');
    expect(erpStore.settings.supervisorStoreLogoUrl).toBe(logoDataUrl);
    expect(erpStore.settings.supervisorDefaultName).toBe('Jahagir Alam');
    expect(erpStore.settings.taxRatePercent).toBe(prevTax);

    expect(() =>
      erpStore.updateSupervisorStoreProfile(
        { supervisorStoreNameEn: 'HACKED' },
        'Cashier 1',
        'salesman',
      ),
    ).toThrow(/Access Denied/i);

    expect(() =>
      erpStore.updateSupervisorStoreProfile(
        { supervisorStoreNameEn: 'HACKED' },
        'Driver 1',
        'driver',
      ),
    ).toThrow(/Access Denied/i);
  });

  it('resolves Store Profile branding ahead of branch header defaults and removes hardcoded MY ERP dummy text', () => {
    const customSettings: ShopSettings = {
      ...originalSettings,
      supervisorStoreNameEn: 'AL NOOR MAIN STORE',
      supervisorStoreNameAr: 'النور المخزن الرئيسي',
      supervisorStoreSubtitleEn: 'Wholesale Mobiles & Electronics',
      supervisorStoreSubtitleAr: 'تجارة الهواتف بالجملة',
      supervisorStoreDivisionEn: 'Head Office Cash Desk',
      supervisorStoreDivisionAr: 'صندوق المكتب الرئيسي',
      supervisorStorePhone: '+97455551234',
      supervisorBillAddress: 'Doha Central Warehouse',
      supervisorStoreCrNumber: 'CR-998877',
      supervisorStoreLogoUrl: '',
      supervisorDefaultName: 'Jahagir Alam',
    };

    const resolved = resolveSupervisorStoreHeader(customSettings, sampleVoucher);
    expect(resolved.shopEn).toBe('AL NOOR MAIN STORE');
    expect(resolved.shopAr).toBe('النور المخزن الرئيسي');
    expect(resolved.subtitleEn).toBe('Wholesale Mobiles & Electronics');
    expect(resolved.divisionEn).toBe('Head Office Cash Desk');
    expect(resolved.phone).toBe('+97455551234');
    expect(resolved.address).toBe('Doha Central Warehouse');
    expect(resolved.crNumber).toBe('CR-998877');
    expect(resolved.supervisorName).toBe('Jahagir Alam');
    expect(resolved.fallbackMonogram).toBe('AN');

    const epsonText = buildEpsonTmU220VoucherText(sampleVoucher, customSettings);
    expect(epsonText).toContain('AL NOOR MAIN STORE');
    expect(epsonText).toContain('Head Office Cash Desk');
    expect(epsonText).toContain('Doha Central Warehouse');
    expect(epsonText).toContain('Tel: +97455551234');
    expect(epsonText).toContain('CR No: CR-998877');
    expect(epsonText).toContain('MAGIC PHONE-SAHANIYA 1');
    // Every Epson TM-U220 line must stay <= 40 chars
    for (const line of epsonText.split('\n')) {
      expect(line.length).toBeLessThanOrEqual(40);
    }
  });

  it('displays STORE & SUPERVISOR PORTAL across Login, Portal Header, i18n, and renders Store Profile Settings + Logo upload', () => {
    expect(LOGIN_SRC).toContain("t('STORE & SUPERVISOR PORTAL')");
    expect(LOGIN_SRC).toContain("t('Supervisor Login')");
    expect(translatePortal('en', 'sup_portal_title')).toBe('STORE & SUPERVISOR PORTAL');
    expect(translatePortal('hi', 'sup_portal_title')).toBe('स्टोर और सुपरवाइजर पोर्टल');
    expect(translatePortal('ar', 'sup_portal_title')).toBe('بوابة المخزن والمشرف');
    expect(translateUi('hi', 'STORE & SUPERVISOR PORTAL')).toBe('स्टोर और सुपरवाइजर पोर्टल');
    expect(translateUi('ar', 'STORE & SUPERVISOR PORTAL')).toBe('بوابة المخزن والمشرف');

    expect(PORTAL_SRC).toContain('data-store-profile-settings="true"');
    expect(PORTAL_SRC).toContain('handleStoreLogoUpload');
    expect(PORTAL_SRC).toContain('updateSupervisorStoreProfile');
    expect(VOUCHER_SRC).toContain('resolveSupervisorStoreHeader');
    expect(VOUCHER_SRC).not.toContain('Wholesale &amp; Cash Division');
  });

  it('auto-translates Store Name & optional labels to Arabic, avoids personal Supervisor placeholder, and enables Product/Watch auto-Arabic sync', () => {
    // 1. Custom store name with blank Arabic auto-resolves Arabic via autoTranslateText
    const autoArabicHeader = resolveSupervisorStoreHeader(
      {
        ...originalSettings,
        supervisorStoreNameEn: 'MAGIC PHONE',
        supervisorStoreNameAr: '',
        supervisorStoreSubtitleEn: '',
        supervisorStoreSubtitleAr: '',
        supervisorStoreDivisionEn: '',
        supervisorStoreDivisionAr: '',
      },
      sampleVoucher,
    );
    expect(autoArabicHeader.shopEn).toBe('MAGIC PHONE');
    expect(autoArabicHeader.shopAr).toBe('ماجيك فون');
    // Unconfigured optional tagline & logo sub-text stay cleanly blank on custom profiles
    expect(autoArabicHeader.subtitleEn).toBe('');
    expect(autoArabicHeader.subtitleAr).toBe('');
    expect(autoArabicHeader.divisionEn).toBe('');
    expect(autoArabicHeader.divisionAr).toBe('');

    // 2. Neutral Supervisor Name placeholder (never leaks currentUser.name such as INFAD) and collapsible optional labels
    expect(PORTAL_SRC).not.toContain('placeholder={currentUser.name}');
    expect(PORTAL_SRC).toContain("placeholder={t('e.g. Store Supervisor Name')}");
    expect(PORTAL_SRC).toContain("t('Optional: Voucher Tagline & Text Below Logo')");
    expect(PORTAL_SRC).toContain('autoTranslateText(v, \'ar\')');

    // 3. Inventory Watch & UnifiedAddProductModal sync automatic secondary/Arabic name & resume auto-fill on clear
    const inventorySrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'InventoryView.tsx'), 'utf8');
    const addModalSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'UnifiedAddProductModal.tsx'), 'utf8');
    expect(inventorySrc).toContain('syncModalLocalName(v, model);');
    expect(inventorySrc).toContain('syncModalLocalName(prodNameEn, nextModel);');
    expect(inventorySrc).toContain('setLocalManuallyEdited(val.trim().length > 0);');
    expect(addModalSrc).toContain('setLocalManuallyEdited(val.trim().length > 0);');
    expect(translateUi('hi', 'Optional: Voucher Tagline & Text Below Logo')).toContain('वैकल्पिक');
  });
});

