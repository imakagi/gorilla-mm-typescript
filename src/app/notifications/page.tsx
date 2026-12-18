'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Ban, Bell, Box, CheckCircle2, CircleDot, FileText, Handshake, MessageSquare,
  ShoppingCart, TriangleAlert, Trophy, X, XCircle, type LucideIcon,
} from 'lucide-react';
import { apiCall, getToken } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { useModal } from '@/components/providers/ModalProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { AppChrome } from '@/components/chrome/AppChrome';
import { fmtAgo } from '@/components/deals/DealCard';
import { playSound } from '@/lib/sound';

interface Notif {
  id: number; kind?: string; title: string; body?: string | null;
  link?: string | null; read?: boolean; read_at?: string | null; created_at: string;
}

const ICONS: Record<string, { icon: LucideIcon; cls: string }> = {
  chat_message: { icon: MessageSquare, cls: 'kind-info' },
  deal_proposed: { icon: FileText, cls: 'kind-info' },
  deal_commenced: { icon: CircleDot, cls: 'kind-ok' },
  deal_accepted: { icon: CheckCircle2, cls: 'kind-ok' },
  deal_delivered: { icon: Box, cls: 'kind-info' },
  deal_completed: { icon: Trophy, cls: 'kind-ok' },
  deal_cancelled: { icon: XCircle, cls: 'kind-err' },
  deal_disputed: { icon: TriangleAlert, cls: 'kind-warn' },
  market_request: { icon: ShoppingCart, cls: 'kind-market' },
  market_accepted: { icon: Handshake, cls: 'kind-ok' },
  market_declined: { icon: Ban, cls: 'kind-err' },
};

function normalizeLink(link?: string | null): string | null {
  if (!link || link === '#') return null;
  if (/^https?:\/\//i.test(link)) return link;
  const clean = link.replace(/^\.?\//, '');
  const [path, query] = clean.split('?');
  const params = new URLSearchParams(query ?? '');
  if (path === 'deal.html') {
    const id = params.get('id');
    return id ? `/deal?id=${encodeURIComponent(id)}` : '/dashboard';
  }
  if (path === 'chat.html') {
    const deal = params.get('deal') || params.get('d');
    return deal ? `/chat?deal=${encodeURIComponent(deal)}` : '/chat';
  }
  const routes: Record<string, string> = {
    'index.html': '/', 'login.html': '/login', 'dashboard.html': '/dashboard',
    'market.html': '/market', 'notifications.html': '/notifications',
    'logs.html': '/logs', 'profile.html': '/profile',
    'privacy.html': '/privacy', 'terms.html': '/terms',
  };
  if (routes[path]) return routes[path] + (query && path !== 'index.html' ? `?${query}` : '');
  return link.startsWith('/') ? link : '/' + clean;
}

type Filter = 'all' | 'unread' | 'deal' | 'market' | 'chat';
const TABS: Array<[Filter, string]> = [
  ['all', 'All'], ['unread', 'Unread'], ['deal', 'Deals'], ['market', 'Market'], ['chat', 'Chat'],
];

export default function NotificationsPage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const modal = useModal();
  const { toast } = useNotify();
  const [items, setItems] = useState<Notif[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [live, setLive] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!loading && !user && !getToken()) router.replace('/login');
  }, [loading, user, router]);

  const load = useCallback(async () => {
    const res = await apiCall<{ items?: Notif[] }>('notifications', { action: 'list' });
    if (!res.success) { toast(res.error || 'Could not load notifications.', 'err'); setItems([]); return; }
    setItems((prev) => {
      const server = (res.items ?? []).map((n) => ({ ...n, read: n.read ?? !!n.read_at }));
      const serverIds = new Set(server.map((n) => n.id));
      const sseOnly = (prev ?? []).filter((n) => !serverIds.has(n.id));
      return [...sseOnly, ...server];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (user) load(); }, [user, load]);
  useEffect(() => {
    const id = setInterval(() => setTick((v) => v + 1), 60000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token || typeof EventSource === 'undefined') return;
    const src = new EventSource('/api/notify/stream?token=' + encodeURIComponent(token));
    src.addEventListener('notification', (e) => {
      try {
        const n = JSON.parse((e as MessageEvent).data) as Notif;
        setLive(true);
        setItems((prev) => {
          if (!prev || prev.some((x) => x.id === n.id)) return prev;
          try { playSound('ping'); } catch { /* ignore */ }
          return [{ ...n, read: false }, ...prev];
        });
      } catch { /* ignore */ }
    });
    src.onopen = () => setLive(true);
    src.onerror = () => { /* EventSource auto-reconnects */ };
    return () => src.close();
  }, []);

  const filtered = useMemo(() => {
    const list = items ?? [];
    switch (filter) {
      case 'unread': return list.filter((n) => !n.read);
      case 'deal': return list.filter((n) => n.kind?.startsWith('deal_'));
      case 'market': return list.filter((n) => n.kind?.startsWith('market_'));
      case 'chat': return list.filter((n) => n.kind === 'chat_message');
      default: return list;
    }
  }, [items, filter]);

  async function openItem(n: Notif) {
    if (!n.read) {
      setItems((prev) => (prev ?? []).map((x) => (x.id === n.id ? { ...x, read: true } : x)));
      apiCall('notifications', { action: 'mark_read', id: n.id }).catch(() => { /* ignore */ });
    }
    const link = normalizeLink(n.link);
    if (link) {
      if (/^https?:\/\//i.test(link)) window.location.href = link;
      else router.push(link);
    }
  }

  async function deleteItem(n: Notif) {
    await apiCall('notifications', { action: 'mark_read', id: n.id }).catch(() => { /* ignore */ });
    setItems((prev) => (prev ?? []).filter((x) => x.id !== n.id));
  }

  async function markAll() {
    await apiCall('notifications', { action: 'mark_all_read' });
    setItems((prev) => (prev ?? []).map((n) => ({ ...n, read: true })));
    toast('All marked as read.', 'ok');
  }

  async function clearAll() {
    const ok = await modal.confirm({
      title: 'Clear all notifications?', body: 'This cannot be undone.',
      ok: 'Clear all', cancel: 'Keep',
    });
    if (!ok) return;
    await apiCall('notifications', { action: 'clear_all' });
    setItems([]);
    toast('Notifications cleared.', 'ok');
  }

  return (
    <AppChrome active="notifications">
      <div className="notif-page-header">
        <div>
          <h1 className="page-title">Notifications</h1>
          <p className="page-sub">All activity on your deals, market listings, and account.</p>
        </div>
        {live && (
          <div className="notif-live-badge"><span className="notif-live-dot" /> Live</div>
        )}
        <div className="notif-actions">
          <button type="button" className="btn-outline" style={{ fontSize: 13, padding: '8px 14px' }} onClick={markAll}>
            Mark all read
          </button>
          <button type="button" className="btn-ghost" style={{ fontSize: 13, padding: '8px 14px' }} onClick={clearAll}>
            Clear all
          </button>
        </div>
      </div>

      <div className="notif-tabs">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" className={`notif-tab${filter === key ? ' active' : ''}`}
            onClick={() => setFilter(key)}>{label}</button>
        ))}
      </div>

      {items === null ? (
        <div className="notif-loading">
          <div className="chat-loading-spinner" style={{ margin: '0 auto 14px' }} />
          <p>Loading notifications…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="notif-empty">
          <div className="notif-empty-icon"><Bell size={36} aria-hidden /></div>
          <div className="notif-empty-title">All caught up</div>
          <p className="notif-empty-sub">No notifications yet. Activity on your deals and market listings will appear here.</p>
        </div>
      ) : (
        <div className="notif-list">
          {filtered.map((n) => {
            const { icon: Icon, cls } = ICONS[n.kind ?? ''] ?? { icon: Bell, cls: '' };
            return (
              <div key={n.id} className={`notif-row${n.read ? '' : ' unread'}`}
                role="button" tabIndex={0}
                onClick={() => openItem(n)}
                onKeyDown={(e) => { if (e.key === 'Enter') openItem(n); }}>
                <div className={`notif-icon ${cls}`}><Icon size={18} aria-hidden /></div>
                <div className="notif-body">
                  <p className="notif-title">{n.title}</p>
                  {n.body && <p className="notif-sub">{n.body}</p>}
                  <div className="notif-meta">
                    <span className="notif-time">{fmtAgo(n.created_at)}</span>
                    {n.kind && <span className="notif-kind-badge">{n.kind.replace(/_/g, ' ')}</span>}
                  </div>
                </div>
                <div className="notif-row-actions">
                  <button type="button" className="notif-delete-btn" title="Delete" aria-label="Delete"
                    onClick={(e) => { e.stopPropagation(); deleteItem(n); }}>
                    <X size={14} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AppChrome>
  );
}
