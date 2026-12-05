import React from 'react';
import { Globe } from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';

interface LanguageSwitcherProps {
  variant?: 'header' | 'sidebar' | 'login' | 'dark';
  collapsed?: boolean;
}

export function LanguageSwitcher({ variant = 'header', collapsed = false }: LanguageSwitcherProps) {
  const { lang, toggleLang } = useLanguage();
  const nextLabel = lang === 'ar' ? 'EN' : 'عربي';
  const fullNextLabel = lang === 'ar' ? 'English' : 'العربية';
  const aria = lang === 'ar' ? 'Switch to English' : 'التبديل إلى العربية';

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={toggleLang}
        title={aria}
        aria-label={aria}
        className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-white/10 whitespace-nowrap"
      >
        <Globe className="h-4 w-4 shrink-0 text-[#C6B697]" />
        {!collapsed && <span>{fullNextLabel}</span>}
      </button>
    );
  }

  if (variant === 'dark') {
    return (
      <button
        type="button"
        onClick={toggleLang}
        title={aria}
        aria-label={aria}
        className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-semibold text-[#EAE6DF] transition-colors hover:bg-white/20 whitespace-nowrap"
      >
        <Globe className="h-3.5 w-3.5 shrink-0 text-[#C6B697]" />
        <span>{nextLabel}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleLang}
      title={aria}
      aria-label={aria}
      className={
        variant === 'login'
          ? 'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#DFD8CA] bg-white px-3.5 text-xs font-semibold text-[#161513] transition-colors hover:bg-[#FAF7F0] whitespace-nowrap'
          : 'inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#E6E3DC] bg-white px-3 text-xs font-semibold text-[#161513] transition-colors hover:bg-[#FAF8F4] whitespace-nowrap'
      }
    >
      <Globe className="h-3.5 w-3.5 shrink-0 text-[#8F7748]" />
      <span>{nextLabel}</span>
    </button>
  );
}
