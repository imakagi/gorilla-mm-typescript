'use client';

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { playSound } from '@/lib/sound';

export interface ConfirmOpts {
  title: string;
  body?: ReactNode;
  ok?: string;
  cancel?: string;
  danger?: boolean;
}
export type AlertOpts = Omit<ConfirmOpts, 'cancel' | 'danger'>;

interface ModalCtx {
  confirm: (opts: ConfirmOpts) => Promise<boolean>;
  alert: (opts: AlertOpts) => Promise<void>;
}

const Ctx = createContext<ModalCtx>({
  confirm: async () => false,
  alert: async () => {},
});

const CSS = `
.gm-modal-overlay{position:fixed;inset:0;background:rgba(0,0,0,0.60);display:flex;align-items:center;justify-content:center;z-index:9100;opacity:0;pointer-events:none;transition:opacity 200ms ease}
.gm-modal-overlay.open{opacity:1;pointer-events:auto}
.gm-modal{background:var(--bg);border:1px solid var(--line);border-radius:0;padding:24px;max-width:420px;width:calc(100vw - 32px);box-shadow:0 8px 32px rgba(0,0,0,0.32);display:flex;flex-direction:column;gap:16px}
.gm-modal-title{font-size:18px;font-weight:600;color:var(--ink);margin:0}
.gm-modal-body{font-size:14px;line-height:1.6;color:var(--ink-2);margin:0}
.gm-modal-actions{display:flex;gap:10px;margin-top:8px}
.gm-modal-btn{flex:1;padding:11px 16px;border:1px solid var(--line);background:transparent;color:var(--ink);font-size:14px;font-weight:600;cursor:pointer;border-radius:0;transition:background 120ms,color 120ms}
.gm-modal-btn:hover{background:var(--bg-1)}
.gm-modal-btn.primary{background:var(--blue);color:#fff;border-color:var(--blue)}
.gm-modal-btn.primary:hover{background:var(--blue-700,#2272d4)}
.gm-modal-btn.danger{color:var(--red,#FF4D4F)}
.gm-modal-btn.danger:hover{background:rgba(255,77,79,0.08)}
@media (prefers-reduced-motion:reduce){.gm-modal-overlay{transition:none!important}}
`;

interface Pending {
  id: number;
  type: 'confirm' | 'alert';
  opts: ConfirmOpts;
  resolve: (value: boolean) => void;
}

export function ModalProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<Pending | null>(null);
  const [open, setOpen] = useState(false);
  const queueRef = useRef<Pending[]>([]);
  const currentRef = useRef<Pending | null>(null);
  const idRef = useRef(0);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!document.getElementById('gm-modal-style')) {
      const style = document.createElement('style');
      style.id = 'gm-modal-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
  }, []);

  const enqueue = useCallback((type: Pending['type'], opts: ConfirmOpts) => (
    new Promise<boolean>((resolve) => {
      const pending: Pending = { id: ++idRef.current, type, opts, resolve };
      if (currentRef.current) {
        queueRef.current.push(pending);
      } else {
        currentRef.current = pending;
        setCurrent(pending);
      }
    })
  ), []);

  const confirm = useCallback((opts: ConfirmOpts) => enqueue('confirm', opts), [enqueue]);
  const alert = useCallback(
    async (opts: AlertOpts): Promise<void> => { await enqueue('alert', opts); },
    [enqueue],
  );

  const settle = useCallback((value: boolean) => {
    const pending = currentRef.current;
    if (!pending) return;
    currentRef.current = null;
    if (navigator.vibrate) navigator.vibrate([value ? 8 : 4]);
    if (value) playSound('success');
    setOpen(false);
    pending.resolve(value);
    setTimeout(() => {
      const next = queueRef.current.shift() ?? null;
      currentRef.current = next;
      setCurrent(next);
    }, 200);
  }, []);

  useEffect(() => {
    if (!current) return;
    const raf = requestAnimationFrame(() => {
      setOpen(true);
      okRef.current?.focus();
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') settle(current.type === 'alert');
      else if (e.key === 'Enter' && current.type === 'alert') settle(true);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKey);
    };
  }, [current, settle]);

  const value = useMemo(() => ({ confirm, alert }), [confirm, alert]);
  const opts = current?.opts;

  return (
    <Ctx.Provider value={value}>
      {children}
      {current && opts ? (
        <div
          className={`gm-modal-overlay${open ? ' open' : ''}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) settle(current.type === 'alert');
          }}
        >
          <div className="gm-modal" role="alertdialog" aria-modal="true" aria-label={opts.title}>
            <h2 className="gm-modal-title">{opts.title}</h2>
            {opts.body ? <p className="gm-modal-body">{opts.body}</p> : null}
            <div className="gm-modal-actions">
              {current.type === 'confirm' ? (
                <button type="button" className="gm-modal-btn" onClick={() => settle(false)}>
                  {opts.cancel || 'Cancel'}
                </button>
              ) : null}
              <button
                type="button"
                ref={okRef}
                className={`gm-modal-btn ${opts.danger ? 'danger' : 'primary'}`}
                style={{
                  ...(current.type === 'alert' ? { flex: 1 } : {}),
                  ...(opts.danger
                    ? { background: 'var(--danger)', color: '#fff', borderColor: 'var(--danger)' }
                    : {}),
                }}
                onClick={() => settle(true)}
              >
                {opts.ok || 'OK'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </Ctx.Provider>
  );
}

export function useModal(): ModalCtx {
  return useContext(Ctx);
}
export default ModalProvider;
