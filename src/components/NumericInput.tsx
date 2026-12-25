import React, { useEffect, useRef, useState } from 'react';

interface NumericInputProps {
  value: number;
  onChangeValue: (val: number) => void;
  mode?: 'decimal' | 'integer';
  min?: number;
  max?: number;
  defaultOnBlur?: number;
  preserveOnEmptyBlur?: boolean;
  emptyWhenZero?: boolean;
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  className?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  onFocus?: React.FocusEventHandler<HTMLInputElement>;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
}

const NumericInputInner: React.FC<NumericInputProps> = ({
  value,
  onChangeValue,
  mode = 'decimal',
  min = 0,
  max,
  defaultOnBlur,
  preserveOnEmptyBlur = false,
  emptyWhenZero = false,
  disabled = false,
  placeholder,
  title,
  className = '',
  inputRef,
  onKeyDown,
  onFocus,
  onBlur,
}) => {
  const formatExternal = (num: number): string => {
    if (!Number.isFinite(num)) return '';
    if (emptyWhenZero && num === 0) return '';
    return String(num);
  };

  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() => formatExternal(value));
  const valueBeforeFocusRef = useRef<number>(value);

  useEffect(() => {
    if (!focused) {
      setDraft(formatExternal(value));
    }
  }, [value, focused, emptyWhenZero]);

  const clampValue = (num: number): number => {
    let next = num;
    if (typeof min === 'number' && next < min) next = min;
    if (typeof max === 'number' && next > max) next = max;
    return mode === 'integer' ? Math.round(next) : next;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;
    let raw = e.target.value;
    if (mode === 'integer') {
      raw = raw.replace(/[^\d]/g, '');
    } else {
      raw = raw.replace(/[^\d.]/g, '');
      const dotIdx = raw.indexOf('.');
      if (dotIdx !== -1) {
        raw = raw.slice(0, dotIdx + 1) + raw.slice(dotIdx + 1).replace(/\./g, '');
      }
    }

    if (raw.length > 1 && raw.startsWith('0') && !raw.startsWith('0.')) {
      raw = raw.replace(/^0+/, '') || '0';
    }

    setDraft(raw);

    // Do NOT immediately overwrite parent value to 0 when field is emptied mid-edit;
    // wait until valid digits are typed or handleBlur commits/restores safely.
    if (raw === '' || raw === '.') {
      return;
    }

    const parsed = mode === 'integer' ? parseInt(raw, 10) : parseFloat(raw);
    if (Number.isFinite(parsed)) {
      if (mode === 'integer' && min >= 1 && parsed < min) {
        // Let user finish typing multi-digit integers without snapping back mid-edit
        return;
      }
      onChangeValue(clampValue(parsed));
    }
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    if (disabled) return;
    valueBeforeFocusRef.current = value;
    setFocused(true);
    setDraft(value === 0 ? '' : formatExternal(value));
    onFocus?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(false);
    if (disabled) {
      onBlur?.(e);
      return;
    }
    const trimmed = draft.trim();
    const emptyFallback =
      preserveOnEmptyBlur && Number.isFinite(valueBeforeFocusRef.current) && valueBeforeFocusRef.current > min
        ? clampValue(valueBeforeFocusRef.current)
        : defaultOnBlur !== undefined
        ? defaultOnBlur
        : min;
    if (trimmed === '' || trimmed === '.') {
      onChangeValue(emptyFallback);
      setDraft(formatExternal(emptyFallback));
    } else {
      const parsed = mode === 'integer' ? parseInt(trimmed, 10) : parseFloat(trimmed);
      const safe = Number.isFinite(parsed) ? clampValue(parsed) : emptyFallback;
      onChangeValue(safe);
      setDraft(formatExternal(safe));
    }
    onBlur?.(e);
  };

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode={mode === 'integer' ? 'numeric' : 'decimal'}
      disabled={disabled}
      readOnly={disabled}
      value={focused ? draft : formatExternal(value)}
      placeholder={placeholder ?? (value === 0 ? '0' : undefined)}
      title={title}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={onKeyDown}
      className={className}
    />
  );
};

export const NumericInput = React.memo(NumericInputInner);
