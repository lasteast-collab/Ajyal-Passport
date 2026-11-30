import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

export type Prefs = { largeText: boolean; highContrast: boolean; reduceMotion: boolean; sound: boolean };
const KEY = 'ajyal.prefs';
const defaults: Prefs = {
  largeText: false, highContrast: false, sound: true,
  reduceMotion: typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
};
const Ctx = createContext<{ prefs: Prefs; setPref: <K extends keyof Prefs>(k: K, v: Prefs[K]) => void } | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(() => {
    try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return defaults; }
  });
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(prefs));
    const c = document.documentElement.classList;
    c.toggle('text-large', prefs.largeText);
    c.toggle('contrast-high', prefs.highContrast);
    c.toggle('motion-reduce', prefs.reduceMotion);
  }, [prefs]);
  return <Ctx.Provider value={{ prefs, setPref: (k, v) => setPrefs((p) => ({ ...p, [k]: v })) }}>{children}</Ctx.Provider>;
}
export function usePrefs() {
  const c = useContext(Ctx);
  if (!c) throw new Error('usePrefs outside provider');
  return c;
}
