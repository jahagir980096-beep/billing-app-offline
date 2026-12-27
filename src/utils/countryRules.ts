import type { CurrencyCode, ShopSettings } from '../types/erp';

export interface CountryRuleProfile {
  currency: CurrencyCode;
  countryName: string;
  countryCode: string;
  phonePlaceholder: string;
  registrationLabel: string;
  taxLabel: string;
  branchTaxFieldLabel: string;
  branchTaxPlaceholder: string;
  vatEnabled: boolean;
  taxRatePercent: number;
  invoicePrefix: string;
  printRegLabel: string;
  printTaxLabel: string;
}

export const COUNTRY_RULES_BY_CURRENCY: Record<CurrencyCode, CountryRuleProfile> = {
  QAR: {
    currency: 'QAR',
    countryName: 'Qatar',
    countryCode: '+974',
    phonePlaceholder: '55123456',
    registrationLabel: 'Commercial Registration (CR #)',
    taxLabel: 'Tax Card / VAT ID (Optional — Qatar 0% VAT)',
    branchTaxFieldLabel: 'Commercial Registration (CR #)',
    branchTaxPlaceholder: 'Optional CR #',
    vatEnabled: false,
    taxRatePercent: 0,
    invoicePrefix: 'INV-QA',
    printRegLabel: 'CR',
    printTaxLabel: '',
  },
  NPR: {
    currency: 'NPR',
    countryName: 'Nepal',
    countryCode: '+977',
    phonePlaceholder: '98XXXXXXXX',
    registrationLabel: 'PAN Number (Nepal)',
    taxLabel: 'VAT Number (Nepal — 13%)',
    branchTaxFieldLabel: 'PAN / VAT Number (Nepal)',
    branchTaxPlaceholder: 'Optional PAN / VAT No.',
    vatEnabled: true,
    taxRatePercent: 13,
    invoicePrefix: 'INV-NP',
    printRegLabel: 'PAN',
    printTaxLabel: 'VAT',
  },
  INR: {
    currency: 'INR',
    countryName: 'India',
    countryCode: '+91',
    phonePlaceholder: '98XXXXXXXX',
    registrationLabel: 'PAN Number (India)',
    taxLabel: 'GSTIN / VAT Number (India)',
    branchTaxFieldLabel: 'PAN / GSTIN Number (India)',
    branchTaxPlaceholder: 'Optional PAN / GSTIN No.',
    vatEnabled: true,
    taxRatePercent: 18,
    invoicePrefix: 'INV-IN',
    printRegLabel: 'PAN',
    printTaxLabel: 'GSTIN',
  },
};

export function normalizeCurrencyCode(currency?: string | null): CurrencyCode {
  const upper = String(currency || 'QAR').trim().toUpperCase();
  if (upper === 'NPR') return 'NPR';
  if (upper === 'INR') return 'INR';
  return 'QAR';
}

export function getCountryRulesForCurrency(currency?: string | null): CountryRuleProfile {
  return COUNTRY_RULES_BY_CURRENCY[normalizeCurrencyCode(currency)];
}

/**
 * Returns the settings patch automatically applied when the active currency changes
 * in Desktop Settings or Mobile Settings.
 */
export function buildCurrencyCountrySettingsPatch(currency: CurrencyCode): Partial<ShopSettings> {
  const rules = getCountryRulesForCurrency(currency);
  return {
    currency: rules.currency,
    defaultWhatsappCountryCode: rules.countryCode,
    vatEnabled: rules.vatEnabled,
    taxRatePercent: rules.taxRatePercent,
    invoicePrefix: rules.invoicePrefix,
  };
}

export function formatCountryRulesSummary(currency?: string | null): string {
  const r = getCountryRulesForCurrency(currency);
  const vatText = r.vatEnabled ? `VAT ON (${r.taxRatePercent}%)` : 'VAT OFF (0%)';
  const printLabels = r.printTaxLabel ? `${r.printRegLabel} / ${r.printTaxLabel}` : r.printRegLabel;
  return `${r.countryName} (${r.currency}) · ${r.countryCode} · ${vatText} · ${r.invoicePrefix} · ${printLabels}`;
}
