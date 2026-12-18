'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';

const CSS = `
.gm-lang-dropdown{position:relative;display:inline-flex}
.gm-lang-btn{background:transparent;border:1px solid var(--line);color:var(--ink);width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;border-radius:0;font-size:14px;font-weight:500}
.gm-lang-btn:hover{background:var(--bg-1)}
.gm-lang-menu{position:absolute;top:calc(100% + 4px);right:0;background:var(--bg);border:1px solid var(--line);border-radius:0;min-width:180px;max-height:70vh;overflow-y:auto;box-shadow:0 4px 12px rgba(0,0,0,0.25);z-index:1000;display:none;flex-direction:column}
.gm-lang-dropdown.open .gm-lang-menu{display:flex}
.gm-lang-item{padding:10px 14px;font-size:13px;color:var(--ink);cursor:pointer;border-bottom:1px solid var(--line);display:flex;align-items:center;gap:8px;transition:background 120ms;background:transparent;text-align:left;width:100%}
.gm-lang-item:last-child{border-bottom:none}
.gm-lang-item:hover{background:var(--bg-1)}
.gm-lang-item.active{background:var(--blue-soft);color:var(--blue);font-weight:600}
.gm-lang-flag{font-size:16px}
html[dir="rtl"] .gm-lang-menu{right:auto;left:0}
`;

export function LanguageMenu({ variant = 'pill' }: { variant?: 'chrome' | 'pill' }) {
  const { lang, setLang, t, langs } = useI18n();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const current = langs.find((l) => l.code === lang) ?? langs[0];

  useEffect(() => {
    if (variant === 'chrome' && !document.getElementById('gm-lang-style')) {
      const style = document.createElement('style');
      style.id = 'gm-lang-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
  }, [variant]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (code: string) => {
    setLang(code);
    setOpen(false);
  };

  if (variant === 'pill') {
    return (
      <div className={`login-langpill${open ? ' open' : ''}`} ref={wrapRef}>
        <button
          type="button"
          className="login-langpill__btn"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={t('lang.label')}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="login-langpill__flag">{current.flag}</span>
          <span className="login-langpill__code">{current.code.toUpperCase()}</span>
          <ChevronDown className="login-langpill__chev" size={12} strokeWidth={2.5} aria-hidden="true" />
        </button>
        <div className="login-langpill__menu" role="listbox" aria-label={t('lang.label')}>
          {langs.map((l) => (
            <button
              key={l.code}
              type="button"
              role="option"
              aria-selected={l.code === lang}
              className={`login-langpill__item${l.code === lang ? ' active' : ''}`}
              onClick={() => pick(l.code)}
            >
              <span className="login-langpill__item-flag">{l.flag}</span>
              <span className="login-langpill__item-name">{l.name}</span>
              <Check className="login-langpill__item-check" size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={`gm-lang-dropdown${open ? ' open' : ''}`} ref={wrapRef}>
      <button
        type="button"
        className="gm-lang-btn"
        title={t('lang.label')}
        aria-label={t('lang.label')}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Globe size={17} aria-hidden="true" />
      </button>
      <div className="gm-lang-menu" role="menu" aria-label={t('lang.label')}>
        {langs.map((l) => (
          <button
            key={l.code}
            type="button"
            role="menuitem"
            className={`gm-lang-item${l.code === lang ? ' active' : ''}`}
            onClick={() => pick(l.code)}
          >
            <span className="gm-lang-flag">{l.flag}</span>
            {l.name}
          </button>
        ))}
      </div>
    </div>
  );
}
export default LanguageMenu;
