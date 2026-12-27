import { describe, expect, it } from 'vitest';
import {
  buildCurrencyCountrySettingsPatch,
  formatCountryRulesSummary,
  getCountryRulesForCurrency,
} from '../countryRules';
import { initialEmployees, initialShopSettings } from '../../services/seedData';
import { ensureNetworkTagInName, formatProductDisplayName } from '../productSpecFormat';
import { amountToQarWords } from '../numberToWords';

describe('Automatic Country Rules based on Currency (QAR / NPR / INR)', () => {
  it('returns Qatar rules for QAR', () => {
    const r = getCountryRulesForCurrency('QAR');
    expect(r.countryCode).toBe('+974');
    expect(r.phonePlaceholder).toBe('55123456');
    expect(r.registrationLabel).toBe('Commercial Registration (CR #)');
    expect(r.taxLabel).toBe('Tax Card / VAT ID (Optional — Qatar 0% VAT)');
    expect(r.vatEnabled).toBe(false);
    expect(r.taxRatePercent).toBe(0);
    expect(r.invoicePrefix).toBe('INV-QA');
    expect(r.printRegLabel).toBe('CR');
    expect(r.printTaxLabel).toBe('');

    const patch = buildCurrencyCountrySettingsPatch('QAR');
    expect(patch).toEqual({
      currency: 'QAR',
      defaultWhatsappCountryCode: '+974',
      vatEnabled: false,
      taxRatePercent: 0,
      invoicePrefix: 'INV-QA',
    });
    expect(formatCountryRulesSummary('QAR')).toContain('+974');
    expect(formatCountryRulesSummary('QAR')).toContain('VAT OFF (0%)');
    expect(formatCountryRulesSummary('QAR')).toContain('INV-QA');
  });

  it('returns Nepal rules for NPR', () => {
    const r = getCountryRulesForCurrency('NPR');
    expect(r.countryCode).toBe('+977');
    expect(r.phonePlaceholder).toBe('98XXXXXXXX');
    expect(r.registrationLabel).toBe('PAN Number (Nepal)');
    expect(r.taxLabel).toBe('VAT Number (Nepal — 13%)');
    expect(r.vatEnabled).toBe(true);
    expect(r.taxRatePercent).toBe(13);
    expect(r.invoicePrefix).toBe('INV-NP');
    expect(r.printRegLabel).toBe('PAN');
    expect(r.printTaxLabel).toBe('VAT');

    const patch = buildCurrencyCountrySettingsPatch('NPR');
    expect(patch).toEqual({
      currency: 'NPR',
      defaultWhatsappCountryCode: '+977',
      vatEnabled: true,
      taxRatePercent: 13,
      invoicePrefix: 'INV-NP',
    });
  });

  it('returns India rules for INR', () => {
    const r = getCountryRulesForCurrency('INR');
    expect(r.countryCode).toBe('+91');
    expect(r.phonePlaceholder).toBe('98XXXXXXXX');
    expect(r.registrationLabel).toBe('PAN Number (India)');
    expect(r.taxLabel).toBe('GSTIN / VAT Number (India)');
    expect(r.vatEnabled).toBe(true);
    expect(r.taxRatePercent).toBe(18);
    expect(r.invoicePrefix).toBe('INV-IN');
    expect(r.printRegLabel).toBe('PAN');
    expect(r.printTaxLabel).toBe('GSTIN');

    const patch = buildCurrencyCountrySettingsPatch('INR');
    expect(patch).toEqual({
      currency: 'INR',
      defaultWhatsappCountryCode: '+91',
      vatEnabled: true,
      taxRatePercent: 18,
      invoicePrefix: 'INV-IN',
    });
  });

  it('does not hardcode 9800961009 in shop or default employee seed data', () => {
    expect(initialShopSettings.phone).not.toContain('9800961009');
    expect(initialShopSettings.ownerContact).not.toContain('9800961009');
    for (const emp of initialEmployees) {
      expect(emp.phone || '').not.toContain('9800961009');
    }
  });

  it('preserves 4G / 5G consistently across Stock Items, Purchase, and Invoices without duplicating', () => {
    expect(formatProductDisplayName('Samsung A35', '8GB', '128GB', undefined, ' / ', 'A35 5G')).toBe(
      'Samsung A35 5G (8GB / 128GB)'
    );
    expect(formatProductDisplayName('Samsung A15 4g', '4GB', '64GB', undefined, ' / ', 'A15 4G')).toBe(
      'Samsung A15 4G (4GB / 64GB)'
    );
    expect(ensureNetworkTagInName('Redmi Note 13', 'Note 13 5G')).toBe('Redmi Note 13 5G');
    expect(ensureNetworkTagInName('Redmi Note 13 5G', 'Note 13 5G')).toBe('Redmi Note 13 5G');
  });

  it('formats amountToQarWords dynamically for QAR (default), NPR, and INR', () => {
    expect(amountToQarWords(125.5)).toBe('One Hundred Twenty Five Qatari Riyals and Fifty Dirhams Only');
    expect(amountToQarWords(125.5, 'NPR')).toBe('One Hundred Twenty Five Nepali Rupees and Fifty Paisa Only');
    expect(amountToQarWords(1, 'INR')).toBe('One Indian Rupee Only');
    expect(amountToQarWords(0, 'INR')).toBe('Zero Indian Rupees Only');
  });
});
