import { DICTIONARIES, LANGS, type LangMeta } from './dictionaries';

export { LANGS, DICTIONARIES };
export type { LangMeta };

export function isSupportedLang(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(DICTIONARIES, code);
}

export function detectLang(): string {
  try {
    const saved = localStorage.getItem('gm_lang');
    if (saved && isSupportedLang(saved)) return saved;
  } catch { /* ignore */ }
  const nav = (navigator.language || '').toLowerCase();
  if (isSupportedLang(nav)) return nav;
  const base = nav.split('-')[0];
  if (base && isSupportedLang(base)) return base;
  return 'en';
}

export function translate(lang: string, key: string, vars?: Record<string, string | number>): string {
  const raw = DICTIONARIES[lang]?.[key] ?? DICTIONARIES.en?.[key];
  if (raw == null) return key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (m, name: string) => (vars[name] != null ? String(vars[name]) : m));
}
