import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';

export const WARRANTY_PRESETS = [
  'No Warranty',
  '3 Months',
  '6 Months',
  '1 Year',
  '2 Years',
  '3 Years',
] as const;

export const CUSTOM_WARRANTY_SENTINEL = '__CUSTOM_WARRANTY__';

export function isPresetWarranty(value?: string): boolean {
  const clean = (value || '').trim();
  if (!clean) return true;
  return (WARRANTY_PRESETS as readonly string[]).includes(clean);
}

interface WarrantyFieldProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  compact?: boolean;
  label?: string;
  className?: string;
  selectRef?: React.Ref<HTMLSelectElement>;
  onEnter?: () => void;
}

export const WarrantyField: React.FC<WarrantyFieldProps> = ({
  value,
  onChange,
  disabled = false,
  compact = false,
  label,
  className = '',
  selectRef,
  onEnter,
}) => {
  const { t } = useLanguage();
  const trimmed = (value || '').trim();
  const isCustom = trimmed !== '' && !isPresetWarranty(trimmed);
  const [customActive, setCustomActive] = React.useState<boolean>(isCustom);
  const customInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (trimmed !== '' && !isPresetWarranty(trimmed)) {
      setCustomActive(true);
    } else if (trimmed !== '' && isPresetWarranty(trimmed)) {
      setCustomActive(false);
    }
  }, [trimmed]);

  const selectValue = customActive ? CUSTOM_WARRANTY_SENTINEL : trimmed || '1 Year';

  const handleSelectKeyDown = (e: React.KeyboardEvent<HTMLSelectElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (customActive && customInputRef.current) {
        customInputRef.current.focus();
        customInputRef.current.select();
        return;
      }
      onEnter?.();
    }
  };

  const handleCustomInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      onEnter?.();
    }
  };

  if (compact) {
    return (
      <div className={`flex flex-col gap-0.5 ${className}`}>
        <select
          ref={selectRef}
          disabled={disabled}
          value={selectValue}
          onChange={(e) => {
            const v = e.target.value;
            if (v === CUSTOM_WARRANTY_SENTINEL) {
              setCustomActive(true);
              if (isPresetWarranty(value)) onChange('');
              setTimeout(() => {
                customInputRef.current?.focus();
              }, 10);
            } else {
              setCustomActive(false);
              onChange(v);
            }
          }}
          onKeyDown={handleSelectKeyDown}
          className="w-full h-7 bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 rounded px-1 text-[11px] font-semibold text-slate-900 dark:text-white outline-none disabled:opacity-60"
          title={t('Select Warranty')}
        >
          {WARRANTY_PRESETS.map((opt) => (
            <option key={opt} value={opt}>
              {t(opt)}
            </option>
          ))}
          <option value={CUSTOM_WARRANTY_SENTINEL}>{t('Custom Warranty')}</option>
        </select>
        {customActive && (
          <input
            ref={customInputRef}
            type="text"
            disabled={disabled}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleCustomInputKeyDown}
            placeholder={t('e.g. 18 Months')}
            className="w-full h-6 bg-white dark:bg-slate-900 border border-cyan-400 focus:border-cyan-500 focus:ring-1 focus:ring-cyan-500 rounded px-1 text-[10px] font-semibold text-slate-900 dark:text-white outline-none disabled:opacity-60"
          />
        )}
      </div>
    );
  }

  return (
    <div className={className}>
      {label !== '' && (
        <label className="text-slate-600 dark:text-slate-400 block mb-1 font-semibold">
          {label || t('Warranty')}
        </label>
      )}
      <select
        ref={selectRef}
        disabled={disabled}
        value={selectValue}
        onChange={(e) => {
          const v = e.target.value;
          if (v === CUSTOM_WARRANTY_SENTINEL) {
            setCustomActive(true);
            if (isPresetWarranty(value)) onChange('');
            setTimeout(() => {
              customInputRef.current?.focus();
            }, 10);
          } else {
            setCustomActive(false);
            onChange(v);
          }
        }}
        onKeyDown={handleSelectKeyDown}
        className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 focus:border-cyan-500 rounded-xl px-3 py-2 text-base md:text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60"
      >
        {WARRANTY_PRESETS.map((opt) => (
          <option key={opt} value={opt}>
            {t(opt)}
          </option>
        ))}
        <option value={CUSTOM_WARRANTY_SENTINEL}>{t('Custom Warranty')}</option>
      </select>
      {customActive && (
        <input
          ref={customInputRef}
          type="text"
          disabled={disabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleCustomInputKeyDown}
          placeholder={t('Enter custom warranty duration (e.g. 18 Months / 90 Days)')}
          className="w-full mt-1.5 bg-white dark:bg-slate-950 border border-cyan-400 rounded-xl px-3 py-1.5 text-base md:text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-60"
        />
      )}
    </div>
  );
};
