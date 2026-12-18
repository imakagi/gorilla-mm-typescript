'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Ban, Bell, Box, CheckCircle2, CircleDot, FileText, Handshake, MessageSquare,
  ShoppingCart, TriangleAlert, Trophy, XCircle, type LucideIcon,
} from 'lucide-react';
import { apiCall, fmtRel, getToken, normalizeLegacyLink } from '@/lib/api';
import { playSound } from '@/lib/sound';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useModal } from '@/components/providers/ModalProvider';
import { useNotify } from '@/components/providers/NotifyProvider';

const CSS = `
.gm-bell-wrap{position:relative;display:inline-flex}
.gm-bell-btn{background:transparent;border:1px solid var(--line);color:var(--ink);width:36px;height:36px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;border-radius:0;position:relative;transition:background 120ms,border-color 120ms;-webkit-tap-highlight-color:transparent}
.gm-bell-btn:hover{background:var(--bg-1)}
.gm-bell-btn svg{display:block}
.gm-bell-badge{position:absolute;top:-4px;right:-4px;min-width:16px;height:16px;padding:0 4px;background:var(--red,#FF4D4F);color:#fff;font-size:10px;font-weight:700;line-height:16px;border-radius:999px;text-align:center;pointer-events:none;box-shadow:0 0 0 1.5px var(--bg);opacity:0;transform:scale(0.6);transition:opacity 140ms,transform 140ms cubic-bezier(0.34,1.56,0.64,1)}
.gm-bell-badge.show{opacity:1;transform:scale(1)}
.gm-bell-menu{position:absolute;top:calc(100% + 6px);right:0;width:360px;max-width:calc(100vw - 24px);max-height:70vh;background:var(--bg);border:1px solid var(--line);box-shadow:0 12px 36px rgba(0,0,0,0.32);z-index:1000;display:none;flex-direction:column;border-radius:0}
.gm-bell-wrap.open .gm-bell-menu{display:flex}
.gm-bell-head{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-bottom:1px solid var(--line)}
.gm-bell-head-title{font-size:14px;font-weight:700;color:var(--ink)}
.gm-bell-head-actions{display:flex;gap:12px}
.gm-bell-head-actions button{background:transparent;border:0;color:var(--ink-3);font-size:12px;cursor:pointer;padding:2px 0}
.gm-bell-head-actions button:hover{color:var(--blue)}
.gm-bell-list{flex:1;overflow-y:auto;scrollbar-width:thin;scrollbar-color:var(--line-2) transparent}
.gm-bell-list::-webkit-scrollbar{width:6px}
.gm-bell-list::-webkit-scrollbar-thumb{background:var(--line-2)}
.gm-bell-empty{padding:32px 16px;text-align:center;color:var(--ink-3);font-size:13px}
.gm-bell-item{display:flex;align-items:flex-start;gap:10px;padding:12px 14px;border-bottom:1px solid var(--line);cursor:pointer;position:relative;transition:background 120ms;text-decoration:none;color:inherit}
.gm-bell-item:last-child{border-bottom:0}
.gm-bell-item:hover{background:var(--bg-1)}
.gm-bell-item.unread{background:var(--blue-tint)}
.gm-bell-item.unread::before{content:'';position:absolute;top:0;bottom:0;left:0;width:3px;background:var(--blue)}
.gm-bell-icon{flex:none;width:28px;height:28px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;background:var(--bg-2);color:var(--ink-2);line-height:1}
.gm-bell-body{flex:1;min-width:0}
.gm-bell-title{font-size:13px;font-weight:600;color:var(--ink);line-height:1.35;margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.gm-bell-sub{font-size:12px;color:var(--ink-3);line-height:1.35;margin:2px 0 0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.gm-bell-time{flex:none;font-size:11px;color:var(--ink-4);margin-left:6px;white-space:nowrap}
.gm-bell-footer{border-top:1px solid var(--line);padding:10px 14px;text-align:center}
.gm-bell-viewall{font-size:12px;font-weight:600;color:var(--blue);text-decoration:none;display:block}
.gm-bell-viewall:hover{color:var(--blue-600)}
html[dir="rtl"] .gm-bell-menu{right:auto;left:0}
html[dir="rtl"] .gm-bell-badge{right:auto;left:-4px}
html[dir="rtl"] .gm-bell-item.unread::before{left:auto;right:0}
@media (max-width:480px){.gm-bell-menu{position:fixed;top:56px;right:8px;left:8px;width:auto;max-width:none;max-height:calc(100vh - 72px)}}
`;

interface BellItem {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  created_at: string;
}

function normalizeItem(raw: Record<string, unknown>): BellItem {
  return {
    id: Number(raw.id),
    kind: String(raw.kind || ''),
    title: String(raw.title || ''),
    body: (raw.body as string) || null,
    link: (raw.link as string) || null,
    read: raw.read != null ? !!raw.read : !!raw.read_at,
    created_at: String(raw.created_at || ''),
  };
}

const KIND_ICONS: Record<string, LucideIcon> = {
  chat_message: MessageSquare,
  deal_commenced: CircleDot,
  deal_proposed: FileText,
  deal_accepted: CheckCircle2,
  deal_delivered: Box,
  deal_completed: Trophy,
  deal_cancelled: XCircle,
  deal_disputed: TriangleAlert,
  market_request: ShoppingCart,
  market_accepted: Handshake,
  market_declined: Ban,
};

export function NotificationBell() {
  const router = useRouter();
  const { user } = useAuth();
  const { t } = useI18n();
  const modal = useModal();
  const { notify } = useNotify();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<BellItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [, setTick] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<BellItem[]>([]);
  itemsRef.current = items;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const userKey = user ? String(user.id ?? user.email ?? '') : '';

  useEffect(() => {
    if (!document.getElementById('gm-bell-style')) {
      const style = document.createElement('style');
      style.id = 'gm-bell-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
  }, []);

  const poll = useCallback(async () => {
    if (!getToken()) return;
    const res = await apiCall<{
      items?: Array<Record<string, unknown>>; unread_count?: number; max_id?: number;
    }>('notifications', { action: 'list' });
    if (!res.success) return;
    const serverItems = (res.items || []).map(normalizeItem);
    const serverIds = new Set(serverItems.map((n) => n.id));
    const sseOnly = itemsRef.current.filter((n) => !serverIds.has(n.id));
    setItems([...sseOnly, ...serverItems]);
    setUnread((prev) => {
      const next = res.unread_count || 0;
      if (prev > 0 && next > prev) playSound('ping');
      return next;
    });
  }, []);

  useEffect(() => {
    if (!userKey || !getToken()) {
      setItems([]);
      setUnread(0);
      return;
    }
    let sse: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    const startPolling = () => {
      if (pollTimer) return;
      pollTimer = setInterval(() => { void poll(); }, 15000);
    };
    const stopPolling = () => {
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
    };
    const startSse = () => {
      const token = getToken();
      if (!token || typeof EventSource === 'undefined') {
        startPolling();
        return;
      }
      sse?.close();
      sse = new EventSource(`/api/notify/stream?token=${encodeURIComponent(token)}`);
      sse.onopen = stopPolling;
      sse.addEventListener('notification', (e) => {
        try {
          const n = normalizeItem(JSON.parse((e as MessageEvent).data));
          if (itemsRef.current.some((x) => x.id === n.id)) return;
          setItems((prev) => [{ ...n, read: false }, ...prev]);
          setUnread((prev) => prev + 1);
          playSound('ping');
          notifyRef.current({
            kind: 'info', title: n.title, body: n.body || '', sound: false,
            link: n.link || undefined,
          });
        } catch { /* ignore */ }
      });
      sse.onerror = () => {
        void poll();
        startPolling();
      };
    };
    void poll();
    startSse();
    const onVisibility = () => {
      if (!document.hidden) {
        void poll();
        if (!sse || sse.readyState === EventSource.CLOSED) startSse();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    const tickTimer = setInterval(() => setTick((v) => v + 1), 60000);
    return () => {
      sse?.close();
      stopPolling();
      clearInterval(tickTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [userKey, poll]);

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

  const markAll = async () => {
    await apiCall('notifications', { action: 'mark_all_read' });
    setItems((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnread(0);
  };

  const clearAll = async () => {
    const ok = await modal.confirm({
      title: 'Clear all notifications?', body: 'This cannot be undone.',
      ok: 'Clear all', cancel: 'Keep',
    });
    if (!ok) return;
    await apiCall('notifications', { action: 'clear_all' });
    setItems([]);
    setUnread(0);
  };

  const openItem = (n: BellItem) => (e: React.MouseEvent) => {
    if (!n.read) {
      void apiCall('notifications', { action: 'mark_read', id: n.id });
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      setUnread((prev) => Math.max(0, prev - 1));
    }
    const href = normalizeLegacyLink(n.link);
    if (href === '#') {
      e.preventDefault();
      setOpen(false);
    } else if (!/^https?:\/\//i.test(href)) {
      e.preventDefault();
      setOpen(false);
      router.push(href);
    }
  };

  return (
    <div className={`gm-bell-wrap${open ? ' open' : ''}`} ref={wrapRef}>
      <button
        type="button"
        className="gm-bell-btn"
        title={t('nav.notifications')}
        aria-label={t('nav.notifications')}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Bell size={18} aria-hidden="true" />
        <span className={`gm-bell-badge${unread > 0 ? ' show' : ''}`}>
          {unread > 9 ? '9+' : unread}
        </span>
      </button>
      <div className="gm-bell-menu" role="dialog" aria-label={t('notif.title')}>
        <div className="gm-bell-head">
          <span className="gm-bell-head-title">{t('notif.title')}</span>
          <div className="gm-bell-head-actions">
            <button type="button" onClick={() => { void markAll(); }}>{t('notif.markall')}</button>
            <button type="button" onClick={() => { void clearAll(); }}>{t('notif.clear')}</button>
          </div>
        </div>
        <div className="gm-bell-list">
          {items.length === 0 ? (
            <div className="gm-bell-empty">{t('notif.empty')}</div>
          ) : items.map((n) => {
            const Icon = KIND_ICONS[n.kind] || Bell;
            const href = normalizeLegacyLink(n.link);
            return (
              <a
                key={n.id}
                className={`gm-bell-item${n.read ? '' : ' unread'}`}
                href={href}
                onClick={openItem(n)}
              >
                <span className="gm-bell-icon" aria-hidden="true"><Icon size={13} /></span>
                <span className="gm-bell-body">
                  <p className="gm-bell-title">{n.title}</p>
                  {n.body ? <p className="gm-bell-sub">{n.body}</p> : null}
                </span>
                <span className="gm-bell-time">{fmtRel(n.created_at, t)}</span>
              </a>
            );
          })}
        </div>
        <div className="gm-bell-footer">
          <Link href="/notifications" className="gm-bell-viewall" onClick={() => setOpen(false)}>
            View all notifications →
          </Link>
        </div>
      </div>
    </div>
  );
}
export default NotificationBell;
