import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type AppLanguage = 'ar' | 'en';

const STORAGE_KEY = 'erizq_app_language_v1';

let activeLanguage: AppLanguage = 'ar';

function readStoredLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'ar';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'en' || raw === 'ar') return raw;
  } catch {
    // ignore storage errors
  }
  return 'ar';
}

export function getCurrentLanguage(): AppLanguage {
  return activeLanguage;
}

function applyDocumentLanguage(lang: AppLanguage): void {
  activeLanguage = lang;
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title =
    lang === 'ar'
      ? 'ERIZQ – نظام إدارة تقارير المبيعات اليومية'
      : 'ERIZQ – Daily Sales Report Management System';
}

// Apply immediately on module load to prevent flash of wrong direction
applyDocumentLanguage(readStoredLanguage());

interface LanguageContextValue {
  lang: AppLanguage;
  isAr: boolean;
  isEn: boolean;
  dir: 'rtl' | 'ltr';
  setLang: (next: AppLanguage) => void;
  toggleLang: () => void;
  bi: (ar: string, en: string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(() => readStoredLanguage());

  const setLang = useCallback((next: AppLanguage) => {
    setLangState(next);
    applyDocumentLanguage(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'ar' ? 'en' : 'ar');
  }, [lang, setLang]);

  useEffect(() => {
    applyDocumentLanguage(lang);
  }, [lang]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY && (e.newValue === 'ar' || e.newValue === 'en')) {
        setLangState(e.newValue);
        applyDocumentLanguage(e.newValue);
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const bi = useCallback((ar: string, en: string) => (lang === 'ar' ? ar : en), [lang]);

  const value = useMemo<LanguageContextValue>(
    () => ({
      lang,
      isAr: lang === 'ar',
      isEn: lang === 'en',
      dir: lang === 'ar' ? 'rtl' : 'ltr',
      setLang,
      toggleLang,
      bi,
    }),
    [lang, setLang, toggleLang, bi],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}
