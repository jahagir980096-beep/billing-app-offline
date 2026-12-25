import React, { useEffect } from 'react';
import { Keyboard, X, Settings, ShieldCheck, Info } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import type { KeyboardShortcutsConfig } from '../types/erp';
import {
  ERP_SHORTCUT_DEFINITIONS,
  PRESERVED_FUNCTION_KEYS,
  formatComboForDisplay,
  resolveEffectiveShortcutConfig,
} from '../utils/keyboardShortcuts';

interface KeyboardShortcutsHelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  config?: KeyboardShortcutsConfig | null;
  onOpenSettings?: () => void;
}

const CATEGORY_ORDER: Array<{ id: 'entry' | 'navigation' | 'reports' | 'general'; title: string }> = [
  { id: 'entry', title: 'Entry, Sales & Forms' },
  { id: 'navigation', title: 'Global Navigation & Search' },
  { id: 'reports', title: 'Reports & Printing' },
  { id: 'general', title: 'Help & Utilities' },
];

export const KeyboardShortcutsHelpModal: React.FC<KeyboardShortcutsHelpModalProps> = ({
  isOpen,
  onClose,
  config,
  onOpenSettings,
}) => {
  const { t, dir } = useLanguage();

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const effective = resolveEffectiveShortcutConfig(config);

  return (
    <div
      data-erp-shortcuts-help-modal="true"
      className="fixed inset-0 z-[95] flex items-center justify-center bg-[#251923]/55 liquid-glass-backdrop p-3 sm:p-4 no-print"
      dir={dir}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="liquid-glass-modal border rounded-2xl w-full max-w-3xl max-h-[88dvh] flex flex-col overflow-hidden text-xs">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-[#E9B7C8]/60 dark:border-slate-700/70 flex items-center justify-between gap-3 bg-[#F8E9EF]/60 dark:bg-[#4A102D]/25">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl erp-btn-primary flex items-center justify-center shrink-0">
              <Keyboard className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black text-[#251923] dark:text-white tracking-tight truncate">
                {t('Keyboard Shortcuts')}
              </h2>
              <p className="text-[11px] text-[#81717B] dark:text-slate-300 truncate">
                {effective.enabled
                  ? t('Global shortcuts active — preserved function keys F2–F11 protected')
                  : t('Global shortcuts are currently paused in Settings')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenSettings && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSettings();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl erp-btn-soft font-bold text-[11px] liquid-glass-btn-press"
              >
                <Settings className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t('Customize in Settings')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('Close')}
              className="w-8 h-8 rounded-xl liquid-glass-control border flex items-center justify-center text-[#251923] dark:text-slate-200 liquid-glass-btn-press"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {!effective.enabled && (
            <div className="p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/50 border border-amber-300/80 dark:border-amber-700/60 text-amber-900 dark:text-amber-200 flex items-center gap-2 font-semibold">
              <Info className="w-4 h-4 shrink-0" />
              <span>{t('Custom global shortcuts are turned OFF. You can re-enable them in Settings → Appearance & Shortcuts.')}</span>
            </div>
          )}

          {/* Global Configurable Shortcuts */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {CATEGORY_ORDER.map((cat) => {
              const items = ERP_SHORTCUT_DEFINITIONS.filter((d) => d.category === cat.id);
              if (items.length === 0) return null;
              return (
                <div
                  key={cat.id}
                  className="p-3.5 rounded-2xl liquid-glass-subcard border space-y-2.5"
                >
                  <h3 className="text-[11px] font-black uppercase tracking-wider text-[#7D1747] dark:text-[#E9B7C8]">
                    {t(cat.title)}
                  </h3>
                  <div className="space-y-2">
                    {items.map((item) => {
                      const combo = effective.bindings[item.id] || item.defaultCombo;
                      const tokens = formatComboForDisplay(combo);
                      return (
                        <div
                          key={item.id}
                          className="flex items-start justify-between gap-2.5 py-1.5 border-b last:border-b-0 border-[#E9B7C8]/35 dark:border-slate-700/50"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-[#251923] dark:text-white flex items-center gap-1.5 flex-wrap">
                              <span>{t(item.label)}</span>
                              {item.posOnly && (
                                <span className="px-1.5 py-0.5 rounded bg-[#F8E9EF] dark:bg-[#7D1747]/35 text-[#7D1747] dark:text-[#E9B7C8] text-[9px] font-black uppercase">
                                  {t('POS Only')}
                                </span>
                              )}
                            </div>
                            <p className="text-[10.5px] text-[#81717B] dark:text-slate-400 leading-snug mt-0.5">
                              {t(item.description)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0 ltr-keep pt-0.5">
                            {tokens.map((tok, i) => (
                              <React.Fragment key={`${item.id}-${tok}-${i}`}>
                                {i > 0 && <span className="text-[10px] text-[#81717B]">+</span>}
                                <kbd className="erp-kbd">{tok}</kbd>
                              </React.Fragment>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Preserved Legacy Function Keys */}
          <div className="p-3.5 rounded-2xl liquid-glass-subcard border space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h3 className="text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                {t('Preserved ERP Function Keys (Protected — Never Overwritten)')}
              </h3>
              <span className="text-[10px] text-[#81717B] dark:text-slate-400">
                {t('F2, F3, F5, F7, F8, F9, F10, F11')}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {PRESERVED_FUNCTION_KEYS.map((fk) => (
                <div
                  key={fk.combo}
                  className="p-2.5 rounded-xl bg-white/65 dark:bg-slate-900/55 border border-[#E9B7C8]/45 dark:border-slate-700/60 space-y-1"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <kbd className="erp-kbd ltr-keep">{fk.combo}</kbd>
                    <span className="text-[9.5px] font-semibold text-[#81717B] dark:text-slate-400 truncate">
                      {t(fk.scope)}
                    </span>
                  </div>
                  <div className="font-bold text-[#251923] dark:text-white text-[11px]">{t(fk.label)}</div>
                  <p className="text-[10px] text-[#81717B] dark:text-slate-400 leading-tight">
                    {t(fk.description)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-2.5 border-t border-[#E9B7C8]/50 dark:border-slate-700/70 bg-white/45 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#81717B] dark:text-slate-400">
          <span>
            {t('Safety: Shortcuts ignore held-key repeats, protect input typing, and require confirmation before completing any sale.')}
          </span>
          <span className="ltr-keep">
            {t('Press')} <kbd className="erp-kbd">Esc</kbd> {t('to close')}
          </span>
        </div>
      </div>
    </div>
  );
};
