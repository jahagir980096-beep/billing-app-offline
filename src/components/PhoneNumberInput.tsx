import React, { useEffect, useMemo, useState } from 'react';
import {
  COUNTRY_CODE_OPTIONS,
  combinePhoneWithCountryCode,
  normalizeCountryCode,
  splitPhoneCountryCode,
} from '../utils/phoneCountryCode';
import { getCountryRulesForCurrency } from '../utils/countryRules';
import { erpStore } from '../services/erpStore';

export interface PhoneNumberInputProps {
  value: string;
  onChange: (fullPhone: string) => void;
  defaultCountryCode?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  compact?: boolean;
  borderClassName?: string;
  className?: string;
  ariaLabel?: string;
}

/**
 * Clean, compact phone number field with an inline country code selector driven by active currency rules.
 * - Never duplicates country prefixes when typing, pasting, or editing existing numbers.
 * - Preserves existing international numbers (including non-default codes like +974 / +977 / +91).
 * - Keeps empty optional phone fields cleanly empty ('').
 */
export const PhoneNumberInput: React.FC<PhoneNumberInputProps> = ({
  value,
  onChange,
  defaultCountryCode,
  placeholder,
  disabled = false,
  required = false,
  compact = false,
  borderClassName,
  className = '',
  ariaLabel = 'Phone number',
}) => {
  const [, setStoreTick] = useState(0);
  useEffect(() => erpStore.subscribe(() => setStoreTick((n) => n + 1)), []);

  const countryRules = getCountryRulesForCurrency(erpStore.settings?.currency);
  const resolvedDefaultCode =
    defaultCountryCode || erpStore.settings?.defaultWhatsappCountryCode || countryRules.countryCode;
  const resolvedPlaceholder = placeholder || countryRules.phonePlaceholder;

  const normalizedDefault = normalizeCountryCode(
    resolvedDefaultCode,
    countryRules.countryCode
  );

  const parsed = useMemo(
    () => splitPhoneCountryCode(value, normalizedDefault),
    [value, normalizedDefault]
  );

  const [selectedCode, setSelectedCode] = useState<string>(parsed.countryCode);

  useEffect(() => {
    if (String(value ?? '').trim()) {
      setSelectedCode(parsed.countryCode);
    } else {
      setSelectedCode(normalizedDefault);
    }
  }, [value, parsed.countryCode, normalizedDefault]);

  const codeOptions = useMemo(() => {
    const exists = COUNTRY_CODE_OPTIONS.some((o) => o.code === selectedCode);
    if (exists) return COUNTRY_CODE_OPTIONS;
    return [
      { code: selectedCode, iso: 'INT', label: `Custom (${selectedCode})` },
      ...COUNTRY_CODE_OPTIONS,
    ];
  }, [selectedCode]);

  const handleCodeChange = (nextCode: string) => {
    const cleanCode = normalizeCountryCode(nextCode, countryRules.countryCode);
    setSelectedCode(cleanCode);
    if (parsed.localNumber.trim()) {
      onChange(combinePhoneWithCountryCode(cleanCode, parsed.localNumber));
    }
  };

  const handleLocalChange = (rawLocal: string) => {
    if (!rawLocal.trim()) {
      onChange('');
      return;
    }
    const trimmed = rawLocal.trim();
    if (trimmed.startsWith('+') || trimmed.startsWith('00')) {
      const nextParsed = splitPhoneCountryCode(trimmed, selectedCode);
      setSelectedCode(nextParsed.countryCode);
      onChange(combinePhoneWithCountryCode(nextParsed.countryCode, nextParsed.localNumber));
      return;
    }
    onChange(combinePhoneWithCountryCode(selectedCode, rawLocal));
  };

  if (compact) {
    return (
      <div
        dir="ltr"
        className={`flex items-center overflow-hidden bg-slate-50 dark:bg-slate-950 border ${
          borderClassName || 'border-slate-300 dark:border-slate-700'
        } rounded h-6 focus-within:ring-1 focus-within:ring-cyan-500 ${
          disabled ? 'opacity-60' : ''
        } ${className}`}
      >
        <select
          value={selectedCode}
          disabled={disabled}
          onChange={(e) => handleCodeChange(e.target.value)}
          aria-label="Country code"
          className="h-full bg-slate-100 dark:bg-slate-900 border-r border-slate-300 dark:border-slate-700 px-1 text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200 outline-none shrink-0 cursor-pointer"
        >
          {codeOptions.map((opt) => (
            <option key={opt.code} value={opt.code}>
              {opt.code}
            </option>
          ))}
        </select>
        <input
          type="tel"
          value={parsed.localNumber}
          disabled={disabled}
          required={required}
          onChange={(e) => handleLocalChange(e.target.value)}
          placeholder={resolvedPlaceholder}
          aria-label={ariaLabel}
          className="flex-1 min-w-0 h-full bg-transparent px-1.5 text-[11px] font-mono text-slate-900 dark:text-white outline-none"
        />
      </div>
    );
  }

  return (
    <div
      dir="ltr"
      className={`flex items-stretch w-full overflow-hidden bg-slate-50 dark:bg-slate-950 border ${
        borderClassName || 'border-slate-300 dark:border-slate-700'
      } rounded-xl focus-within:ring-2 focus-within:ring-cyan-500/40 focus-within:border-cyan-500 ${
        disabled ? 'opacity-60' : ''
      } ${className}`}
    >
      <select
        value={selectedCode}
        disabled={disabled}
        onChange={(e) => handleCodeChange(e.target.value)}
        aria-label="Country code"
        className="bg-slate-100 dark:bg-slate-900 border-r border-slate-300 dark:border-slate-700 px-2 py-2 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 outline-none shrink-0 cursor-pointer"
      >
        {codeOptions.map((opt) => (
          <option key={opt.code} value={opt.code}>
            {opt.code} {opt.iso}
          </option>
        ))}
      </select>
      <input
        type="tel"
        value={parsed.localNumber}
        disabled={disabled}
        required={required}
        onChange={(e) => handleLocalChange(e.target.value)}
        placeholder={resolvedPlaceholder}
        aria-label={ariaLabel}
        className="flex-1 min-w-0 bg-transparent px-3 py-2 text-base md:text-xs font-mono text-slate-900 dark:text-white outline-none"
      />
    </div>
  );
};

export interface CountryCodeSelectProps {
  value?: string;
  onChange: (code: string) => void;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}

/**
 * Compact selector for configuring the default country calling code (defaults to active currency's country code).
 */
export const CountryCodeSelect: React.FC<CountryCodeSelectProps> = ({
  value,
  onChange,
  disabled = false,
  className = '',
  ariaLabel = 'Default country code',
}) => {
  const activeCurrencyCode = getCountryRulesForCurrency(erpStore.settings?.currency).countryCode;
  const normalized = normalizeCountryCode(value, activeCurrencyCode);
  const options = useMemo(() => {
    const exists = COUNTRY_CODE_OPTIONS.some((o) => o.code === normalized);
    if (exists) return COUNTRY_CODE_OPTIONS;
    return [
      { code: normalized, iso: 'INT', label: `Custom (${normalized})` },
      ...COUNTRY_CODE_OPTIONS,
    ];
  }, [normalized]);

  return (
    <select
      dir="ltr"
      value={normalized}
      disabled={disabled}
      onChange={(e) => onChange(normalizeCountryCode(e.target.value, activeCurrencyCode))}
      aria-label={ariaLabel}
      className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-base md:text-xs text-slate-900 dark:text-white font-mono font-bold disabled:opacity-60 ${className}`}
    >
      {options.map((opt) => (
        <option key={opt.code} value={opt.code}>
          {opt.label}
        </option>
      ))}
    </select>
  );
};
