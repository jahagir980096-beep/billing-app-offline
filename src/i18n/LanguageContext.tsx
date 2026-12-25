import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Language } from '../types/erp';
import { getUiTranslations, translations, UI_LANGUAGES_ORDERED } from './translations';
import { NonEnglishLanguage, ROLE_LABELS, UI_PHRASES } from './uiPhrases';
import { erpStore } from '../services/erpStore';

export const UI_LANGUAGE_STORAGE_KEY = 'my_erp_ui_language';

const VALID_LANGUAGES: Language[] = ['en', 'ar', 'ne', 'hi'];

export function normalizeLanguage(lang?: string | null): Language {
  if (lang && (VALID_LANGUAGES as string[]).includes(lang)) {
    return lang as Language;
  }
  return 'en';
}

export function getStoredUiLanguage(): Language {
  try {
    const raw = localStorage.getItem(UI_LANGUAGE_STORAGE_KEY);
    return normalizeLanguage(raw);
  } catch {
    return 'en';
  }
}

export function applyDocumentLanguageAttributes(lang: Language) {
  if (typeof document === 'undefined') return;
  const dir: 'rtl' | 'ltr' = lang === 'ar' ? 'rtl' : 'ltr';
  const html = document.documentElement;
  if (html.dir !== dir) html.dir = dir;
  if (html.lang !== lang) html.lang = lang;
  html.setAttribute('data-ui-lang', lang);
}

function interpolateVars(text: string, vars?: Record<string, string | number>): string {
  if (!vars) return text;
  let result = text;
  for (const [k, v] of Object.entries(vars)) {
    result = result.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
  }
  return result;
}

function resolveDotPath(obj: Record<string, unknown>, path: string): string | undefined {
  if (!path.includes('.')) {
    const direct = obj[path];
    return typeof direct === 'string' ? direct : undefined;
  }
  const parts = path.split('.');
  let curr: unknown = obj;
  for (const part of parts) {
    if (curr && typeof curr === 'object' && part in (curr as Record<string, unknown>)) {
      curr = (curr as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return typeof curr === 'string' ? curr : undefined;
}

export function translateUi(
  lang: Language,
  keyOrText: string,
  vars?: Record<string, string | number>,
): string {
  if (!keyOrText) return '';

  // 1. Try dot-path or structured key in translations[lang] first
  const structuredDict = translations[lang] || translations.en;
  const structuredEn = translations.en;
  if (keyOrText.includes('.')) {
    const found = resolveDotPath(structuredDict as unknown as Record<string, unknown>, keyOrText);
    if (found) return interpolateVars(found, vars);
    const enFound = resolveDotPath(structuredEn as unknown as Record<string, unknown>, keyOrText);
    if (enFound && lang === 'en') return interpolateVars(enFound, vars);
  }

  // 2. For non-English, check flat phrase dictionary (exact, then trimmed preserving whitespace)
  if (lang !== 'en') {
    const dict = UI_PHRASES[lang as NonEnglishLanguage];
    if (dict) {
      if (Object.prototype.hasOwnProperty.call(dict, keyOrText)) {
        return interpolateVars(dict[keyOrText], vars);
      }
      const trimmed = keyOrText.trim();
      if (trimmed && Object.prototype.hasOwnProperty.call(dict, trimmed)) {
        const leading = keyOrText.slice(0, keyOrText.indexOf(trimmed));
        const trailing = keyOrText.slice(keyOrText.indexOf(trimmed) + trimmed.length);
        return interpolateVars(`${leading}${dict[trimmed]}${trailing}`, vars);
      }
    }
    // Also check flat top-level string keys on structuredDict
    const topVal = (structuredDict as unknown as Record<string, unknown>)[keyOrText];
    if (typeof topVal === 'string') {
      return interpolateVars(topVal, vars);
    }
  } else {
    const topVal = (structuredEn as unknown as Record<string, unknown>)[keyOrText];
    if (typeof topVal === 'string') {
      return interpolateVars(topVal, vars);
    }
  }

  // 3. Fallback to English input
  return interpolateVars(keyOrText, vars);
}

export function translateRoleName(lang: Language, role?: string | null): string {
  if (!role) return '';
  const norm = role.toLowerCase().replace(/[\s-]+/g, '_');
  const map = ROLE_LABELS[lang] || ROLE_LABELS.en;
  if (map[norm]) return map[norm];
  // Fallback phrase lookup
  return translateUi(lang, role);
}

export interface LanguageContextValue {
  language: Language;
  setLanguage: (lang: Language, userId?: string) => void;
  t: (keyOrText: string, vars?: Record<string, string | number>) => string;
  tr: ReturnType<typeof getUiTranslations>;
  dir: 'rtl' | 'ltr';
  isRtl: boolean;
  translateRole: (role?: string | null) => string;
  supportedLanguages: typeof UI_LANGUAGES_ORDERED;
}

const initialStoredLang = getStoredUiLanguage();
applyDocumentLanguageAttributes(initialStoredLang);

const LanguageContext = createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(initialStoredLang);

  useEffect(() => {
    applyDocumentLanguageAttributes(language);
  }, [language]);

  // Listen to storage events across tabs
  useEffect(() => {
    const handleStorage = (e: StorageEvent) => {
      if (e.key === UI_LANGUAGE_STORAGE_KEY && e.newValue) {
        const next = normalizeLanguage(e.newValue);
        setLanguageState(next);
        applyDocumentLanguageAttributes(next);
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  const setLanguage = useCallback((nextInput: Language, userId?: string) => {
    const next = normalizeLanguage(nextInput);
    try {
      localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota / private mode issues
    }
    applyDocumentLanguageAttributes(next);
    setLanguageState(next);

    if (userId) {
      try {
        erpStore.setUserLanguage(userId, next);
      } catch {
        // Non-blocking: local UI language switch still succeeds offline/without user doc
      }
    }
  }, []);

  const tr = useMemo(() => getUiTranslations(language), [language]);
  const dir: 'rtl' | 'ltr' = language === 'ar' ? 'rtl' : 'ltr';
  const isRtl = dir === 'rtl';

  const t = useCallback(
    (keyOrText: string, vars?: Record<string, string | number>) =>
      translateUi(language, keyOrText, vars),
    [language],
  );

  const translateRole = useCallback(
    (role?: string | null) => translateRoleName(language, role),
    [language],
  );

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      t,
      tr,
      dir,
      isRtl,
      translateRole,
      supportedLanguages: UI_LANGUAGES_ORDERED,
    }),
    [language, setLanguage, t, tr, dir, isRtl, translateRole],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    // Graceful fallback if rendered outside provider
    const lang = getStoredUiLanguage();
    const tr = getUiTranslations(lang);
    const dir: 'rtl' | 'ltr' = lang === 'ar' ? 'rtl' : 'ltr';
    return {
      language: lang,
      setLanguage: (next) => {
        try {
          localStorage.setItem(UI_LANGUAGE_STORAGE_KEY, next);
        } catch {
          // ignore
        }
        applyDocumentLanguageAttributes(next);
      },
      t: (keyOrText, vars) => translateUi(lang, keyOrText, vars),
      tr,
      dir,
      isRtl: dir === 'rtl',
      translateRole: (role) => translateRoleName(lang, role),
      supportedLanguages: UI_LANGUAGES_ORDERED,
    };
  }
  return ctx;
}
