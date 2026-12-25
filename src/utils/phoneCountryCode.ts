export interface CountryCodeOption {
  code: string;
  iso: string;
  label: string;
}

export const DEFAULT_PHONE_COUNTRY_CODE = '+977';
export const OWNER_DEFAULT_PHONE = '+9779800961009';

export const COUNTRY_CODE_OPTIONS: CountryCodeOption[] = [
  { code: '+977', iso: 'NP', label: 'Nepal (+977)' },
  { code: '+974', iso: 'QA', label: 'Qatar (+974)' },
  { code: '+971', iso: 'AE', label: 'UAE (+971)' },
  { code: '+966', iso: 'SA', label: 'Saudi Arabia (+966)' },
  { code: '+91', iso: 'IN', label: 'India (+91)' },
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
 * Normalizes a country calling code string to `+<digits>`, falling back to `+977`.
 */
export function normalizeCountryCode(
  code?: string | null,
  fallback: string = DEFAULT_PHONE_COUNTRY_CODE
): string {
  const cleaned = String(code ?? '').trim().replace(/^00/, '+');
  const digits = cleaned.replace(/\D/g, '');
  if (!digits || digits.length > 4) {
    const fbDigits = String(fallback || DEFAULT_PHONE_COUNTRY_CODE).replace(/\D/g, '');
    return `+${fbDigits || '977'}`;
  }
  return `+${digits}`;
}

/**
 * Formats the owner's known phone number (`9800961009`) to `+9779800961009`
 * without altering any other existing phone numbers or duplicating `+977`.
 */
export function formatKnownOwnerPhone(raw?: string | null): string {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  const digits = value.replace(/\D/g, '');
  if (
    digits === '9800961009' ||
    digits === '09800961009' ||
    digits === '9779800961009' ||
    digits === '009779800961009'
  ) {
    return OWNER_DEFAULT_PHONE;
  }
  return value;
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
    // Generic custom country code separated by space/dash (e.g. "+61 412345678")
    const genericMatch = compact.match(/^(\+\d{1,4})[\s\-]+(.*)$/);
    if (genericMatch) {
      return {
        countryCode: genericMatch[1],
        localNumber: genericMatch[2].trim(),
      };
    }
    // Generic unseparated unknown code: keep fallback and strip leading '+' only if not matchable
    const unseparatedMatch = compact.match(/^(\+\d{1,3})(\d{6,})$/);
    if (unseparatedMatch) {
      return {
        countryCode: unseparatedMatch[1],
        localNumber: unseparatedMatch[2],
      };
    }
    return { countryCode: fallback, localNumber: compact.replace(/^\+/, '') };
  }

  // Handle known owner number entered without '+'
  const digitsOnly = raw.replace(/\D/g, '');
  if (digitsOnly === '9800961009' || digitsOnly === '09800961009') {
    return { countryCode: '+977', localNumber: '9800961009' };
  }
  if (digitsOnly === '9779800961009') {
    return { countryCode: '+977', localNumber: '9800961009' };
  }

  // Handle bare number already starting with known 3-digit country code + local digits (e.g. "9779800961009" or "97455112233")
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

  // If the user pasted a full international number into the local box, parse it cleanly
  if (trimmedLocal.startsWith('+') || trimmedLocal.startsWith('00')) {
    const parsed = splitPhoneCountryCode(trimmedLocal, normalizedCode);
    const cleanRest = parsed.localNumber.replace(/^0+(?=\d{7,})/, '').trim();
    if (!cleanRest) return '';
    return `${parsed.countryCode}${cleanRest}`;
  }

  // Strip duplicate leading country code digits if already present (e.g. "9779800961009" with "+977")
  const rawDigits = trimmedLocal.replace(/\D/g, '');
  if (
    codeDigits.length >= 2 &&
    rawDigits.startsWith(codeDigits) &&
    rawDigits.length >= codeDigits.length + 7
  ) {
    return `${normalizedCode}${rawDigits.slice(codeDigits.length)}`;
  }

  // Strip leading trunk '0' when combining with a country code (e.g. "09800961009" -> "+9779800961009")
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

  // Known Nepal number without country code
  if (digits === '9800961009' || digits === '09800961009') {
    return '9779800961009';
  }

  // Already prefixed with fallback or known country code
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
