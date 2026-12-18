'use client';

import {
  createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode,
} from 'react';
import { LANGS, detectLang, isSupportedLang, translate, type LangMeta } from '@/shared/i18n';

interface I18nCtx {
  lang: string;
  setLang: (code: string) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  langs: LangMeta[];
}

const Ctx = createContext<I18nCtx>({
  lang: 'en',
  setLang: () => {},
  t: (key, vars) => translate('en', key, vars),
  langs: LANGS,
});

function applyLang(code: string): void {
  const meta = LANGS.find((l) => l.code === code);
  document.documentElement.setAttribute('lang', code);
  document.documentElement.setAttribute('dir', meta?.dir ?? 'ltr');
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState('en');

  useEffect(() => {
    const initial = detectLang();
    setLangState(initial);
    applyLang(initial);
  }, []);

  const setLang = useCallback((code: string) => {
    if (!isSupportedLang(code)) return;
    setLangState(code);
    applyLang(code);
    try { localStorage.setItem('gm_lang', code); } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent('gmLanguageChanged', { detail: { lang: code } }));
  }, []);

  const t = useCallback(
    (key: string, vars?: Record<string, string | number>) => translate(lang, key, vars),
    [lang],
  );

  const value = useMemo(
    () => ({ lang, setLang, t, langs: LANGS }),
    [lang, setLang, t],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18nCtx {
  return useContext(Ctx);
}
export default I18nProvider;
