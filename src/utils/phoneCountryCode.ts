export interface CountryCodeOption {
  code: string;
  iso: string;
  label: string;
}

export type SupportedCurrencyCode = 'QAR' | 'NPR' | 'INR';

export interface CountryBusinessRules {
  currency: SupportedCurrencyCode;
  countryName: string;
  countryCode: string;
  phonePlaceholder: string;
  registrationLabel: string;
  registrationShortLabel: string;
  registrationPlaceholder: string;
  taxLabel: string;
  taxShortLabel: string;
  taxPlaceholder: string;
  branchTaxFieldLabel: string;
  branchTaxPlaceholder: string;
  defaultVatEnabled: boolean;
  defaultTaxRatePercent: number;
  defaultInvoicePrefix: string;
}

export const COUNTRY_RULES_BY_CURRENCY: Record<SupportedCurrencyCode, CountryBusinessRules> = {
  QAR: {
    currency: 'QAR',
    countryName: 'Qatar',
    countryCode: '+974',
    phonePlaceholder: '55123456',
    registrationLabel: 'Commercial Registration (CR #)',
    registrationShortLabel: 'CR',
    registrationPlaceholder: 'e.g. CR-123456',
    taxLabel: 'Tax Card / VAT ID (Optional — Qatar 0% VAT)',
    taxShortLabel: 'Tax ID',
    taxPlaceholder: 'Optional (0% VAT in Qatar)',
    branchTaxFieldLabel: 'CR / Tax Card Number (Qatar)',
    branchTaxPlaceholder: 'e.g. CR-123456',
    defaultVatEnabled: false,
    defaultTaxRatePercent: 0,
    defaultInvoicePrefix: 'INV-QA',
  },
  NPR: {
    currency: 'NPR',
    countryName: 'Nepal',
    countryCode: '+977',
    phonePlaceholder: '98XXXXXXXX',
    registrationLabel: 'PAN Number (Nepal)',
    registrationShortLabel: 'PAN',
    registrationPlaceholder: 'e.g. 601234567 (9-digit PAN)',
    taxLabel: 'VAT Number (Nepal — 13%)',
    taxShortLabel: 'VAT',
    taxPlaceholder: 'e.g. 301234567 (9-digit VAT)',
    branchTaxFieldLabel: 'PAN / VAT Number (Nepal)',
    branchTaxPlaceholder: 'e.g. PAN 601234567 / VAT 301234567',
    defaultVatEnabled: true,
    defaultTaxRatePercent: 13,
    defaultInvoicePrefix: 'INV-NP',
  },
  INR: {
    currency: 'INR',
    countryName: 'India',
    countryCode: '+91',
    phonePlaceholder: '98XXXXXXXX',
    registrationLabel: 'PAN Number (India)',
    registrationShortLabel: 'PAN',
    registrationPlaceholder: 'e.g. ABCDE1234F (10-char PAN)',
    taxLabel: 'GSTIN / VAT Number (India)',
    taxShortLabel: 'GSTIN',
    taxPlaceholder: 'e.g. 27ABCDE1234F1Z5 (15-char GSTIN)',
    branchTaxFieldLabel: 'GSTIN / PAN Number (India)',
    branchTaxPlaceholder: 'e.g. 27ABCDE1234F1Z5',
    defaultVatEnabled: true,
    defaultTaxRatePercent: 18,
    defaultInvoicePrefix: 'INV-IN',
  },
};

export function getCountryRulesForCurrency(currency?: string | null): CountryBusinessRules {
  const code = String(currency || 'QAR').toUpperCase() as SupportedCurrencyCode;
  return COUNTRY_RULES_BY_CURRENCY[code] || COUNTRY_RULES_BY_CURRENCY.QAR;
}

export const DEFAULT_PHONE_COUNTRY_CODE = '+974';
export const OWNER_DEFAULT_PHONE = '';

export const COUNTRY_CODE_OPTIONS: CountryCodeOption[] = [
  { code: '+974', iso: 'QA', label: 'Qatar (+974)' },
  { code: '+977', iso: 'NP', label: 'Nepal (+977)' },
  { code: '+91', iso: 'IN', label: 'India (+91)' },
  { code: '+971', iso: 'AE', label: 'UAE (+971)' },
  { code: '+966', iso: 'SA', label: 'Saudi Arabia (+966)' },
  { code: '+965', iso: 'KW', label: 'Kuwait (+965)' },
  { code: '+968', iso: 'OM', label: 'Oman (+968)' },
  { code: '+973', iso: 'BH', label: 'Bahrain (+973)' },
  { code: '+880', iso: 'BD', label: 'Bangladesh (+880)' },
  { code: '+92', iso: 'PK', label: 'Pakistan (+92)' },
  { code: '+63', iso: 'PH', label: 'Philippines (+63)' },
  { code: '+44', iso: 'GB', label: 'UK (+44)' },
  { code: '+1', iso: 'US', label: 'USA/Canada (+1)' },
];

// Longest prefixes first so '+977' matches before '+9' or '+1'
const SORTED_KNOWN_CODES = [...COUNTRY_CODE_OPTIONS]
  .map((o) => o.code)
  .sort((a, b) => b.length - a.length);

/**
 * Normalizes a country calling code string to `+<digits>`, falling back to the active default code.
 */
export function normalizeCountryCode(
  code?: string | null,
  fallback: string = DEFAULT_PHONE_COUNTRY_CODE
): string {
  const cleaned = String(code ?? '').trim().replace(/^00/, '+');
  const digits = cleaned.replace(/\D/g, '');
  if (!digits || digits.length > 4) {
    const fbDigits = String(fallback || DEFAULT_PHONE_COUNTRY_CODE).replace(/\D/g, '');
    return `+${fbDigits || '974'}`;
  }
  return `+${digits}`;
}

/**
 * Returns the trimmed phone string without forcing any hardcoded personal number.
 */
export function formatKnownOwnerPhone(raw?: string | null): string {
  return String(raw ?? '').trim();
}

/**
 * Splits a stored or pasted phone number into `{ countryCode, localNumber }`
 * without losing existing codes or duplicating prefixes.
 */
export function splitPhoneCountryCode(
  rawPhone?: string | null,
  defaultCode: string = DEFAULT_PHONE_COUNTRY_CODE
): { countryCode: string; localNumber: string } {
  const fallback = normalizeCountryCode(defaultCode, DEFAULT_PHONE_COUNTRY_CODE);
  const raw = String(rawPhone ?? '').trim();
  if (!raw) {
    return { countryCode: fallback, localNumber: '' };
  }

  // Handle explicit international prefix (+... or 00...)
  const intl = raw.startsWith('00') ? `+${raw.slice(2)}` : raw;
  if (intl.startsWith('+')) {
    const compact = `+${intl.slice(1).replace(/^\s+/, '')}`;
    for (const known of SORTED_KNOWN_CODES) {
      if (compact.startsWith(known)) {
        const rest = compact.slice(known.length).replace(/^[\s\-().]+/, '');
        return { countryCode: known, localNumber: rest };
      }
    }
    const genericMatch = compact.match(/^(\+\d{1,4})[\s\-]+(.*)$/);
    if (genericMatch) {
      return {
        countryCode: genericMatch[1],
        localNumber: genericMatch[2].trim(),
      };
    }
    const unseparatedMatch = compact.match(/^(\+\d{1,3})(\d{6,})$/);
    if (unseparatedMatch) {
      return {
        countryCode: unseparatedMatch[1],
        localNumber: unseparatedMatch[2],
      };
    }
    return { countryCode: fallback, localNumber: compact.replace(/^\+/, '') };
  }

  // Handle bare number already starting with known country code + local digits (e.g. "97455112233" or "9779812345678")
  const digitsOnly = raw.replace(/\D/g, '');
  for (const known of SORTED_KNOWN_CODES) {
    const codeDigits = known.slice(1);
    if (codeDigits.length >= 2 && digitsOnly.startsWith(codeDigits) && digitsOnly.length >= codeDigits.length + 7) {
      const rest = digitsOnly.slice(codeDigits.length);
      return { countryCode: known, localNumber: rest };
    }
  }

  return { countryCode: fallback, localNumber: raw };
}

/**
 * Combines a selected country code and local number cleanly as `+<codeDigits><local>`
 * without ever duplicating the country code prefix.
 */
export function combinePhoneWithCountryCode(
  countryCode: string,
  localNumber: string
): string {
  const trimmedLocal = String(localNumber ?? '').trim();
  if (!trimmedLocal) return '';

  const normalizedCode = normalizeCountryCode(countryCode, DEFAULT_PHONE_COUNTRY_CODE);
  const codeDigits = normalizedCode.slice(1);

  if (trimmedLocal.startsWith('+') || trimmedLocal.startsWith('00')) {
    const parsed = splitPhoneCountryCode(trimmedLocal, normalizedCode);
    const cleanRest = parsed.localNumber.replace(/^0+(?=\d{7,})/, '').trim();
    if (!cleanRest) return '';
    return `${parsed.countryCode}${cleanRest}`;
  }

  const rawDigits = trimmedLocal.replace(/\D/g, '');
  if (
    codeDigits.length >= 2 &&
    rawDigits.startsWith(codeDigits) &&
    rawDigits.length >= codeDigits.length + 7
  ) {
    return `${normalizedCode}${rawDigits.slice(codeDigits.length)}`;
  }

  const cleanedLocal = trimmedLocal.replace(/^0+(?=\d{7,})/, '').replace(/\s+/g, '');
  if (!cleanedLocal) return '';
  return `${normalizedCode}${cleanedLocal}`;
}

/**
 * Formats a phone number into clean digits for `https://wa.me/<digits>` without duplicating country codes.
 */
export function formatWhatsAppDigits(
  rawPhone?: string | null,
  defaultCode: string = DEFAULT_PHONE_COUNTRY_CODE
): string {
  const raw = String(rawPhone ?? '').trim();
  if (!raw) return '';

  const fallbackDigits = normalizeCountryCode(defaultCode, DEFAULT_PHONE_COUNTRY_CODE).slice(1);

  if (raw.startsWith('+')) {
    return raw.replace(/\D/g, '');
  }
  if (raw.startsWith('00')) {
    return raw.slice(2).replace(/\D/g, '');
  }

  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';

  if (digits.startsWith(fallbackDigits) && digits.length >= fallbackDigits.length + 7) {
    return digits;
  }
  for (const known of SORTED_KNOWN_CODES) {
    const codeDigits = known.slice(1);
    if (codeDigits.length >= 2 && digits.startsWith(codeDigits) && digits.length >= codeDigits.length + 7) {
      return digits;
    }
  }

  const withoutTrunkZero = digits.replace(/^0+(?=\d{7,})/, '');
  return `${fallbackDigits}${withoutTrunkZero}`;
}
