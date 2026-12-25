import React, { useEffect, useState } from 'react';
import { Keyboard, RotateCcw, ShieldCheck, AlertTriangle, Check } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import type { ErpShortcutActionId, KeyboardShortcutsConfig } from '../types/erp';
import {
  ERP_SHORTCUT_DEFINITIONS,
  PRESERVED_FUNCTION_KEYS,
  eventToShortcutCombo,
  formatComboForDisplay,
  getDefaultShortcutBindings,
  persistShortcutConfigLocally,
  resolveEffectiveShortcutConfig,
  validateShortcutBinding,
} from '../utils/keyboardShortcuts';

interface KeyboardShortcutsSettingsCardProps {
  config?: KeyboardShortcutsConfig | null;
  onChange: (nextConfig: KeyboardShortcutsConfig) => void;
}

export const KeyboardShortcutsSettingsCard: React.FC<KeyboardShortcutsSettingsCardProps> = ({
  config,
  onChange,
}) => {
  const { t } = useLanguage();
  const effective = resolveEffectiveShortcutConfig(config);
  const [recordingId, setRecordingId] = useState<ErpShortcutActionId | null>(null);
  const [conflictError, setConflictError] = useState<string | null>(null);

  const commitConfig = (next: KeyboardShortcutsConfig) => {
    persistShortcutConfigLocally(next);
    onChange(next);
  };

  useEffect(() => {
    if (!recordingId) return;
    const onCaptureKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setRecordingId(null);
        setConflictError(null);
        return;
      }
      const candidate = eventToShortcutCombo(e);
      if (!candidate) return;
      const validation = validateShortcutBinding(recordingId, candidate, effective.bindings);
      if (!validation.valid || !validation.normalized) {
        setConflictError(validation.error || t('Invalid or conflicting shortcut combination.'));
        return;
      }
      const nextBindings = {
        ...(config?.bindings || {}),
        [recordingId]: validation.normalized,
      };
      commitConfig({
        enabled: effective.enabled,
        bindings: nextBindings,
      });
      setRecordingId(null);
      setConflictError(null);
    };
    window.addEventListener('keydown', onCaptureKey, true);
    return () => window.removeEventListener('keydown', onCaptureKey, true);
  }, [recordingId, effective.bindings, effective.enabled, config?.bindings, t]);

  const handleResetSingle = (id: ErpShortcutActionId) => {
    const nextBindings = { ...(config?.bindings || {}) };
    delete nextBindings[id];
    setConflictError(null);
    setRecordingId(null);
    commitConfig({
      enabled: effective.enabled,
      bindings: nextBindings,
    });
  };

  const handleResetAll = () => {
    setConflictError(null);
    setRecordingId(null);
    commitConfig({
      enabled: true,
      bindings: {},
    });
  };

  const defaults = getDefaultShortcutBindings();

  return (
    <div
      data-erp-shortcuts-settings="true"
      className="p-4 sm:p-5 rounded-2xl liquid-glass-subcard border space-y-4 text-xs"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl erp-btn-primary flex items-center justify-center shrink-0">
            <Keyboard className="w-4 h-4 text-white" />
          </div>
          <div>
            <h4 className="text-sm font-black text-[#251923] dark:text-white">
              {t('Global Keyboard Shortcuts')}
            </h4>
            <p className="text-[11px] text-[#81717B] dark:text-slate-400">
              {t('Customize shortcuts with automatic conflict detection. Preserved function keys F2–F11 cannot be overwritten.')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              commitConfig({
                enabled: !effective.enabled,
                bindings: { ...(config?.bindings || {}) },
              })
            }
            className={`px-3 py-1.5 rounded-xl font-bold border transition ${
              effective.enabled
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            {effective.enabled ? t('Shortcuts: ON') : t('Shortcuts: OFF')}
          </button>
          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl erp-btn-soft font-bold liquid-glass-btn-press"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t('Reset Defaults')}</span>
          </button>
        </div>
      </div>

      {conflictError && (
        <div className="p-2.5 rounded-xl bg-rose-50/90 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 flex items-center gap-2 font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{t(conflictError)}</span>
        </div>
      )}

      {/* Configurable Shortcut Rows */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
        {ERP_SHORTCUT_DEFINITIONS.map((def) => {
          const currentCombo = effective.bindings[def.id] || defaults[def.id];
          const isModified = currentCombo !== def.defaultCombo;
          const isRecording = recordingId === def.id;
          const tokens = formatComboForDisplay(currentCombo);

          return (
            <div
              key={def.id}
              className={`p-3 rounded-xl border flex items-center justify-between gap-2.5 transition ${
                isRecording
                  ? 'bg-[#F8E9EF] dark:bg-[#7D1747]/35 border-[#7D1747] dark:border-[#E9B7C8]'
                  : 'bg-white/65 dark:bg-slate-900/55 border-[#E9B7C8]/50 dark:border-slate-700/70'
              }`}
            >
              <div className="min-w-0">
                <div className="font-bold text-[#251923] dark:text-white flex items-center gap-1.5 flex-wrap">
                  <span>{t(def.label)}</span>
                  {def.posOnly && (
                    <span className="px-1.5 py-0.5 rounded bg-[#F8E9EF] dark:bg-[#7D1747]/40 text-[#7D1747] dark:text-[#E9B7C8] text-[9px] font-black uppercase">
                      {t('POS Only')}
                    </span>
                  )}
                </div>
                <div className="text-[10.5px] text-[#81717B] dark:text-slate-400 leading-snug mt-0.5">
                  {t(def.description)}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={!effective.enabled || def.id === 'closeOrCancel'}
                  onClick={() => {
                    setConflictError(null);
                    setRecordingId(isRecording ? null : def.id);
                  }}
                  title={
                    def.id === 'closeOrCancel'
                      ? t('Esc is locked for reliable modal closing')
                      : t('Click to record a new key combination')
                  }
                  className={`px-2 py-1 rounded-lg border font-mono text-[10.5px] font-bold ltr-keep transition ${
                    isRecording
                      ? 'erp-btn-primary text-white animate-pulse'
                      : 'liquid-glass-control text-[#4A102D] dark:text-[#F8E9EF] disabled:opacity-60'
                  }`}
                >
                  {isRecording ? (
                    t('Press keys...')
                  ) : (
                    <span className="inline-flex items-center gap-0.5">
                      {tokens.map((tok, i) => (
                        <React.Fragment key={`${def.id}-${tok}-${i}`}>
                          {i > 0 && <span className="opacity-60">+</span>}
                          <span>{tok}</span>
                        </React.Fragment>
                      ))}
                    </span>
                  )}
                </button>
                {isModified && (
                  <button
                    type="button"
                    onClick={() => handleResetSingle(def.id)}
                    title={t('Restore Default')}
                    className="p-1.5 rounded-lg liquid-glass-control border text-[#81717B] hover:text-[#7D1747] dark:hover:text-[#E9B7C8]"
                  >
                    <RotateCcw className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Protected Function Keys Summary */}
      <div className="p-3 rounded-xl bg-emerald-50/75 dark:bg-emerald-950/35 border border-emerald-300/70 dark:border-emerald-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-bold">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>{t('Protected Function Keys (Always Preserved)')}:</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 ltr-keep">
          {PRESERVED_FUNCTION_KEYS.map((fk) => (
            <span
              key={fk.combo}
              title={fk.description}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/80 dark:bg-slate-900/70 border border-emerald-300/70 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-200 font-mono text-[10px] font-bold"
            >
              <Check className="w-2.5 h-2.5" />
              {fk.combo}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};
