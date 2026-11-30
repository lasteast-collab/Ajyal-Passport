import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { LANGS, STRINGS, type Lang, type StringKey } from './strings';

export type Translatable = Partial<Record<Lang, string>> | null | undefined;
type Ctx = {
  lang: Lang;
  dir: 'ltr' | 'rtl';
  setLang: (l: Lang, persist?: boolean) => void;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
  /** Pick the right language from database content ({en, ar, he}) with fallbacks. */
  tr: (v: Translatable) => string;
  fmtDate: (d: string | Date, withTime?: boolean) => string;
  fmtNum: (n: number) => string;
};
const I18nContext = createContext<Ctx | null>(null);
const KEY = 'ajyal.lang';

export function pickTr(v: Translatable, lang: Lang): string {
  if (!v) return '';
  return v[lang] || v.en || v.ar || v.he || '';
}

export function I18nProvider({ children, defaultLang = 'ar' }: { children: ReactNode; defaultLang?: Lang }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = localStorage.getItem(KEY) as Lang | null;
    return saved && STRINGS[saved] ? saved : defaultLang;
  });
  const dir = LANGS.find((l) => l.code === lang)!.dir;

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = useCallback((l: Lang, persist = true) => {
    if (persist) localStorage.setItem(KEY, l);
    setLangState(l);
  }, []);

  const value = useMemo<Ctx>(() => {
    const locale = lang === 'ar' ? 'ar-EG-u-nu-latn' : lang === 'he' ? 'he-IL' : 'en-GB';
    return {
      lang, dir, setLang,
      t: (key, vars) => {
        let s = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
        if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
        return s;
      },
      tr: (v) => pickTr(v, lang),
      fmtDate: (d, withTime) =>
        new Intl.DateTimeFormat(locale, { dateStyle: 'medium', ...(withTime ? { timeStyle: 'short' } : {}) }).format(new Date(d)),
      fmtNum: (n) => new Intl.NumberFormat(locale).format(n),
    };
  }, [lang, dir, setLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n outside provider');
  return ctx;
}
