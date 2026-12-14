import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  AppLanguageCode,
  getLanguageMeta,
  LanguagePreference,
  resolveLanguageSelection,
  TranslationKey,
  translateKey,
} from './translations';
import { configureKaonaToasts } from '../utils/kaonaKit';

const LANG_STORAGE_KEY = 'kaona:locale';
const LEGACY_LANG_STORAGE_KEY = 'kaona_pdf_language_pref_v1';

interface PlatformLocaleHints {
  installerLanguage?: string | null;
  systemLocale?: string | null;
  preferredLanguages?: string[] | null;
}

interface I18nContextValue {
  languagePreference: LanguagePreference;
  setLanguagePreference: (pref: LanguagePreference) => void;
  language: AppLanguageCode;
  autoDetectedLanguage: AppLanguageCode;
  detectionSource: 'installer' | 'system' | 'default';
  localeBcp47: string;
  updatePlatformLocaleHints: (hints: PlatformLocaleHints) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [languagePreference, setLanguagePreferenceState] = useState<LanguagePreference>(() => {
    try {
      const saved =
        localStorage.getItem(LANG_STORAGE_KEY) ||
        localStorage.getItem(LEGACY_LANG_STORAGE_KEY);
      if (saved) {
        localStorage.setItem(LANG_STORAGE_KEY, saved);
        return saved as LanguagePreference;
      }
    } catch {
      // ignore
    }
    return 'auto';
  });

  const [hints, setHints] = useState<PlatformLocaleHints>({});

  const setLanguagePreference = useCallback((pref: LanguagePreference) => {
    setLanguagePreferenceState(pref);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, pref);
    } catch {
      // ignore
    }
  }, []);

  const updatePlatformLocaleHints = useCallback((nextHints: PlatformLocaleHints) => {
    setHints((prev) => ({
      installerLanguage:
        nextHints.installerLanguage !== undefined
          ? nextHints.installerLanguage
          : prev.installerLanguage,
      systemLocale:
        nextHints.systemLocale !== undefined ? nextHints.systemLocale : prev.systemLocale,
      preferredLanguages:
        nextHints.preferredLanguages !== undefined
          ? nextHints.preferredLanguages
          : prev.preferredLanguages,
    }));
  }, []);

  const resolved = useMemo(
    () => resolveLanguageSelection(languagePreference, hints),
    [languagePreference, hints]
  );

  const meta = useMemo(() => getLanguageMeta(resolved.effectiveLanguage), [resolved.effectiveLanguage]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = resolved.effectiveLanguage;
      document.documentElement.dir = meta.dir === 'rtl' ? 'rtl' : 'ltr';
      configureKaonaToasts(
        translateKey(resolved.effectiveLanguage, 'notifications.label'),
        translateKey(resolved.effectiveLanguage, 'notifications.close')
      );
    }
  }, [resolved.effectiveLanguage, meta.dir]);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) =>
      translateKey(resolved.effectiveLanguage, key, vars),
    [resolved.effectiveLanguage]
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      languagePreference,
      setLanguagePreference,
      language: resolved.effectiveLanguage,
      autoDetectedLanguage: resolved.autoDetectedLanguage,
      detectionSource: resolved.detectionSource,
      localeBcp47: meta.bcp47,
      updatePlatformLocaleHints,
      t,
    }),
    [languagePreference, setLanguagePreference, resolved, meta, updatePlatformLocaleHints, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    return {
      languagePreference: 'auto',
      setLanguagePreference: () => {},
      language: 'en',
      autoDetectedLanguage: 'en',
      detectionSource: 'default',
      localeBcp47: 'en-US',
      updatePlatformLocaleHints: () => {},
      t: (key, vars) => translateKey('en', key, vars),
    };
  }
  return ctx;
}
