'use client';

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Check, Diamond, X } from 'lucide-react';
import { normalizeLegacyLink } from '@/lib/api';
import { playSound } from '@/lib/sound';

export type NotifyKind = 'info' | 'ok' | 'err' | 'warn';

export interface NotifyOpts {
  kind?: NotifyKind;
  title?: string;
  body?: string;
  message?: string;
  link?: string;
  duration?: number;
  sound?: boolean;
}

interface NotifyCtx {
  toast: (msg: string, kind?: 'ok' | 'err') => void;
  notify: (opts: NotifyOpts) => void;
  dismissAll: () => void;
}

const Ctx = createContext<NotifyCtx>({
  toast: () => {}, notify: () => {}, dismissAll: () => {},
});

const CSS = `
.gm-notif-stack{position:fixed;top:76px;left:14px;z-index:8500;display:flex;flex-direction:column;gap:10px;max-width:min(92vw,360px);pointer-events:none}
@media (max-width:720px){.gm-notif-stack{top:70px;left:10px;max-width:calc(100vw - 20px)}}
.gm-notif{background:var(--card);border:1px solid var(--line);border-left:3px solid var(--blue);color:var(--ink);padding:12px 14px;font-size:14px;line-height:1.4;display:flex;align-items:flex-start;gap:10px;pointer-events:auto;cursor:default;transform:translateX(-120%);opacity:0;transition:transform 320ms cubic-bezier(0.2,0.7,0.2,1),opacity 200ms ease;border-radius:0;box-shadow:0 6px 20px rgba(0,0,0,0.28);position:relative;overflow:hidden}
.gm-notif.show{transform:translateX(0);opacity:1}
.gm-notif.dismissing{transform:translateX(-120%);opacity:0}
.gm-notif.kind-ok{border-left-color:var(--green,#2BBF6B)}
.gm-notif.kind-err{border-left-color:var(--red,#FF4D4F)}
.gm-notif.kind-warn{border-left-color:var(--gold,#F5B400)}
.gm-notif-icon{flex-shrink:0;width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;color:var(--blue);line-height:1}
.gm-notif.kind-ok .gm-notif-icon{color:var(--green,#2BBF6B)}
.gm-notif.kind-err .gm-notif-icon{color:var(--red,#FF4D4F)}
.gm-notif.kind-warn .gm-notif-icon{color:var(--gold,#F5B400)}
.gm-notif-body{flex:1;min-width:0}
.gm-notif-title{font-size:13px;font-weight:700;margin:0 0 2px;text-transform:uppercase;letter-spacing:0.05em;color:var(--ink-2)}
.gm-notif-msg{font-size:14px;color:var(--ink);word-break:break-word}
.gm-notif-close{background:transparent;border:none;color:var(--ink-3);cursor:pointer;padding:0;width:22px;height:22px;flex-shrink:0;display:inline-flex;align-items:center;justify-content:center;line-height:1}
.gm-notif-close:hover{color:var(--ink)}
.gm-notif-progress{position:absolute;bottom:0;left:0;height:2px;background:var(--blue);opacity:0.5;transform-origin:left center}
.gm-notif.kind-ok .gm-notif-progress{background:var(--green,#2BBF6B)}
.gm-notif.kind-err .gm-notif-progress{background:var(--red,#FF4D4F)}
.gm-notif.kind-warn .gm-notif-progress{background:var(--gold,#F5B400)}
@media (prefers-reduced-motion:reduce){.gm-notif{transition:none!important}}
`;

interface Item extends Required<Pick<NotifyOpts, 'kind' | 'duration'>> {
  id: number;
  title: string;
  body: string;
  link?: string;
}

function KindIcon({ kind }: { kind: NotifyKind }) {
  if (kind === 'ok') return <Check size={15} strokeWidth={3} aria-hidden="true" />;
  if (kind === 'err') return <X size={15} strokeWidth={3} aria-hidden="true" />;
  if (kind === 'warn') return <AlertTriangle size={15} aria-hidden="true" />;
  return <Diamond size={13} aria-hidden="true" />;
}

function NotifCard({
  item, onDismiss, onOpen,
}: {
  item: Item;
  onDismiss: (id: number) => void;
  onOpen: (item: Item) => void;
}) {
  const [shown, setShown] = useState(false);
  const [dismissing, setDismissing] = useState(false);
  const progressRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAtRef = useRef(0);
  const remainingRef = useRef(item.duration);

  const dismiss = useCallback(() => {
    if (dismissing) return;
    setDismissing(true);
    setShown(false);
    setTimeout(() => onDismiss(item.id), 300);
  }, [dismissing, item.id, onDismiss]);

  const arm = useCallback(() => {
    if (item.duration <= 0) return;
    const prog = progressRef.current;
    if (prog) {
      prog.style.transition = 'none';
      prog.style.width = `${(remainingRef.current / item.duration) * 100}%`;
      requestAnimationFrame(() => {
        prog.style.transition = `width ${remainingRef.current}ms linear`;
        prog.style.width = '0%';
      });
    }
    startedAtRef.current = Date.now();
    timerRef.current = setTimeout(dismiss, remainingRef.current);
  }, [dismiss, item.duration]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    arm();
    return () => {
      cancelAnimationFrame(raf);
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pause = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    remainingRef.current = Math.max(
      0, remainingRef.current - (Date.now() - startedAtRef.current),
    );
    const prog = progressRef.current;
    if (prog && item.duration > 0) {
      prog.style.transition = 'none';
      prog.style.width = `${(remainingRef.current / item.duration) * 100}%`;
    }
  };

  return (
    <div
      className={`gm-notif kind-${item.kind}${shown ? ' show' : ''}${dismissing ? ' dismissing' : ''}`}
      role="status"
      onMouseEnter={pause}
      onMouseLeave={arm}
      onClick={() => { if (item.link) { onOpen(item); dismiss(); } }}
      style={item.link ? { cursor: 'pointer' } : undefined}
    >
      <span className="gm-notif-icon"><KindIcon kind={item.kind} /></span>
      <div className="gm-notif-body">
        {item.title ? <div className="gm-notif-title">{item.title}</div> : null}
        <div className="gm-notif-msg">{item.body}</div>
      </div>
      <button
        type="button"
        className="gm-notif-close"
        aria-label="Dismiss"
        onClick={(e) => { e.stopPropagation(); dismiss(); }}
      >
        <X size={16} aria-hidden="true" />
      </button>
      <div className="gm-notif-progress" ref={progressRef} />
    </div>
  );
}

export function NotifyProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);
  const [toastState, setToastState] = useState<{ msg: string; kind?: 'ok' | 'err'; show: boolean } | null>(null);
  const idRef = useRef(0);
  const toastTimers = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  useEffect(() => {
    if (!document.getElementById('gm-notify-style')) {
      const style = document.createElement('style');
      style.id = 'gm-notify-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
  }, []);

  const notify = useCallback((opts: NotifyOpts) => {
    const kind = opts.kind ?? 'info';
    const item: Item = {
      id: ++idRef.current,
      kind,
      title: opts.title ?? '',
      body: opts.body ?? opts.message ?? '',
      link: opts.link,
      duration: opts.duration ?? 5400,
    };
    setItems((prev) => [...prev, item]);
    if (opts.sound !== false) {
      if (kind === 'ok') playSound('success');
      else if (kind === 'err' || kind === 'warn') playSound('error');
    }
  }, []);

  const toast = useCallback((msg: string, kind?: 'ok' | 'err') => {
    toastTimers.current.forEach(clearTimeout);
    setToastState({ msg, kind, show: false });
    requestAnimationFrame(() => {
      setToastState((prev) => (prev ? { ...prev, show: true } : prev));
    });
    toastTimers.current = [
      setTimeout(() => {
        setToastState((prev) => (prev ? { ...prev, show: false } : prev));
        toastTimers.current.push(setTimeout(() => setToastState(null), 250));
      }, 2800),
    ];
    if (kind === 'ok') playSound('success');
    else if (kind === 'err') playSound('error');
  }, []);

  const dismissAll = useCallback(() => setItems([]), []);
  const onDismiss = useCallback(
    (id: number) => setItems((prev) => prev.filter((i) => i.id !== id)),
    [],
  );
  const onOpen = useCallback((item: Item) => {
    if (!item.link) return;
    const href = normalizeLegacyLink(item.link);
    if (/^https?:\/\//i.test(href)) window.location.href = href;
    else if (href !== '#') router.push(href);
  }, [router]);

  const value = useMemo(
    () => ({ toast, notify, dismissAll }),
    [toast, notify, dismissAll],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="gm-notif-stack" aria-live="polite" aria-atomic="false">
        {items.map((item) => (
          <NotifCard key={item.id} item={item} onDismiss={onDismiss} onOpen={onOpen} />
        ))}
      </div>
      {toastState ? (
        <div
          className={`gm-toast${toastState.kind ? ` gm-toast-${toastState.kind}` : ''}${toastState.show ? ' show' : ''}`}
          role="status"
        >
          {toastState.msg}
        </div>
      ) : null}
    </Ctx.Provider>
  );
}

export function useNotify(): NotifyCtx {
  return useContext(Ctx);
}
export default NotifyProvider;
