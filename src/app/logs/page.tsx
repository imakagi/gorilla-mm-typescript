'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiCall, getToken } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useModal } from '@/components/providers/ModalProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { useLiveDeals } from '@/components/providers/LiveDealsProvider';
import { AppChrome } from '@/components/chrome/AppChrome';
import { fmtAgo, fmtDateTime, parseDate, type DealView } from '@/components/deals/DealCard';
import { playSound } from '@/lib/sound';

interface SessionInfo {
  created_at?: string; expires_at?: string; last_seen_at?: string;
  ip?: string; user_agent?: string; current?: boolean;
}

function fmtAmount(num?: string): string {
  const n = parseFloat(num ?? '');
  if (Number.isNaN(n)) return '0';
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K';
  return n.toFixed(2);
}

const cardStyle = {
  background: 'var(--bg-1)', padding: 16, borderRadius: 0, border: '1px solid var(--line)',
} as const;
const labelStyle = {
  fontSize: 12, color: 'var(--ink-3)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 8,
} as const;
const valueStyle = { fontSize: 28, fontWeight: 600, color: 'var(--ink)' } as const;
const detailStyle = { fontSize: 11, color: 'var(--ink-3)', marginTop: 4 } as const;

export default function LogsPage() {
  const router = useRouter();
  const { user, loading, refresh } = useAuth();
  const { t } = useI18n();
  const modal = useModal();
  const { toast, notify } = useNotify();
  const { version } = useLiveDeals();
  const [deals, setDeals] = useState<DealView[] | null>(null);
  const [dismissed, setDismissed] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!loading && !user && !getToken()) router.replace('/login');
  }, [loading, user, router]);

  useEffect(() => { refresh(); }, [refresh]);

  const load = useCallback(async () => {
    const res = await apiCall<{ deals?: DealView[] }>('deals', { action: 'list' });
    if (!res.success) { setDeals([]); return; }
    try { setDismissed(JSON.parse(localStorage.getItem('gm_dismissed_deals') || '{}')); }
    catch { setDismissed({}); }
    setDeals([...(res.deals ?? [])].sort(
      (a, b) => (parseDate(b.updated_at)?.getTime() ?? 0) - (parseDate(a.updated_at)?.getTime() ?? 0),
    ));
  }, []);

  useEffect(() => { if (user) load(); }, [user, load, version]);
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) load(); }, 60000);
    return () => clearInterval(id);
  }, [load]);

  const metrics = useMemo(() => {
    const list = deals ?? [];
    const completed = list.filter((d) => d.status === 'completed').length;
    const total = list.length;
    const successRate = total > 0 ? Math.round((completed / total) * 100) : 0;
    const created = parseDate(user?.created_at);
    const ageDays = created ? (Date.now() - created.getTime()) / 86400000 : 0;
    let trustScore = 70;
    if (successRate > 50) trustScore += 15;
    if (ageDays > 30) trustScore += 10;
    if (user?.verified) trustScore += 5;
    return {
      completed, total, successRate,
      trustScore: Math.min(100, trustScore),
      ageDays: Math.floor(ageDays), created,
    };
  }, [deals, user]);

  const sessions = ((user as unknown as { sessions?: SessionInfo[] } | null)?.sessions ?? [])
    .filter((s) => s && typeof s === 'object');
  const visibleDeals = (deals ?? []).filter((d) => !dismissed[d.public_id]);

  async function clearArchived() {
    const ok = await modal.confirm({
      title: 'Clear archived deals?',
      body: 'This will hide completed and cancelled deals from the list. (Data remains on the server.)',
      ok: 'Clear', cancel: 'Keep',
    });
    if (!ok) return;
    try { playSound('success'); } catch { /* ignore */ }
    const next = { ...dismissed };
    const res = await apiCall<{ deals?: DealView[] }>('deals', { action: 'list' });
    (res.deals ?? []).forEach((d) => {
      if (d.status === 'completed' || d.status === 'cancelled') next[d.public_id] = true;
    });
    localStorage.setItem('gm_dismissed_deals', JSON.stringify(next));
    setDismissed(next);
    await load();
    notify({ kind: 'ok', title: 'Cleared', body: 'Archived deals hidden.' });
  }

  async function copyId(id: string) {
    try {
      await navigator.clipboard.writeText(id);
      toast('Copied', 'ok');
      try { playSound('sent'); } catch { /* ignore */ }
    } catch { /* clipboard unavailable */ }
  }

  const loginRows: Array<[string, string]> = [
    ['Last login', user?.last_login ? `${fmtDateTime(user.last_login)} (${fmtAgo(user.last_login)})` : 'No login recorded yet'],
    ['Account created', user?.created_at ? fmtDateTime(user.created_at) : '—'],
    ['Username', user?.username ? '@' + user.username : 'Not set'],
    ['Email', user?.email || '—'],
    ['Verified', user?.verified ? 'Yes — gold tick' : 'No'],
    ['Two-factor auth', user?.two_fa_enabled ? 'Enabled' : 'Disabled'],
    ...(user?.telegram_username
      ? [['Telegram', '@' + user.telegram_username] as [string, string]]
      : []),
    ...(sessions.length
      ? [['Active sessions', String(sessions.length)] as [string, string]]
      : []),
  ];

  return (
    <AppChrome active="logs">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('logs.title') === 'logs.title' ? 'My Logs' : t('logs.title')}</h1>
          <p className="page-sub">{t('logs.sub')}</p>
        </div>
      </div>

      <div className="section">
        <h2 className="section-title">{t('logs.trust_profile')}</h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(140px,1fr))', gap: 12, marginBottom: 16 }}>
          <div style={cardStyle}>
            <div style={labelStyle}>Trust Score</div>
            <div style={valueStyle}>{deals === null ? '—' : metrics.trustScore}</div>
            <div style={detailStyle}>{deals === null ? 'Computing…' : `${metrics.successRate}% success rate`}</div>
          </div>
          <div style={cardStyle}>
            <div style={labelStyle}>Success Rate</div>
            <div style={valueStyle}>{deals === null ? '—' : `${metrics.successRate}%`}</div>
            <div style={detailStyle}>{metrics.completed} of {metrics.total} deals</div>
          </div>
          <div style={cardStyle}>
            <div style={labelStyle}>Account Age</div>
            <div style={valueStyle}>{metrics.created ? `${metrics.ageDays}d` : '—'}</div>
            <div style={detailStyle}>{metrics.created ? metrics.created.toLocaleDateString() : '—'}</div>
          </div>
        </div>
      </div>

      <div className="section">
        <h2 className="section-title">{t('logs.login_activity')}</h2>
        <div style={{ border: '1px solid var(--line)' }}>
          {loginRows.map(([label, value]) => (
            <div key={label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderBottom: '1px solid var(--line)', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>{label}</span>
              <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink)' }}>{value}</span>
            </div>
          ))}
          {sessions.map((s, i) => (
            <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderBottom: '1px solid var(--line)', gap: 12, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>
                Session{s.current ? ' (current)' : ''}{s.ip ? ` · ${s.ip}` : ''}
              </span>
              <span style={{ fontSize: 13, color: 'var(--ink)' }}>
                {s.last_seen_at || s.created_at
                  ? fmtDateTime(s.last_seen_at || s.created_at)
                  : s.expires_at ? `expires ${fmtDateTime(s.expires_at)}` : '—'}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
          <h2 className="section-title" style={{ margin: 0 }}>{t('logs.all_deals')}</h2>
          <button type="button" className="btn-outline" style={{ padding: '8px 12px', fontSize: 13 }} onClick={clearArchived}>
            {t('deals.btn.clear')}
          </button>
        </div>
        {deals === null ? (
          <div className="deals-empty">
            <div className="chat-loading-spinner" style={{ margin: '0 auto 14px' }} />
            <p>{t('common.loading')}</p>
          </div>
        ) : visibleDeals.length === 0 ? (
          <p style={{ color: 'var(--ink-3)', textAlign: 'center', padding: 20, margin: 0 }}>No deals yet.</p>
        ) : (
          <div style={{ border: '1px solid var(--line)' }}>
            {visibleDeals.map((d) => {
              const statusColor = d.status === 'completed' ? '#2BBF6B'
                : d.status === 'disputed' ? '#FF4D4F' : 'var(--ink-3)';
              return (
                <div key={d.public_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 14px', borderBottom: '1px solid var(--line)', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <Link href={`/deal?id=${encodeURIComponent(d.public_id)}`}
                      style={{ fontSize: 13, fontWeight: 500, color: 'var(--ink)' }}>
                      {d.public_id.slice(0, 8)}…{d.public_id.slice(-4)}
                    </Link>
                    <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>
                      {fmtAmount(d.amount)} {d.asset_symbol}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: statusColor }}>{d.status}</div>
                    <div style={{ fontSize: 12, color: 'var(--ink-3)', marginTop: 2 }}>{fmtAgo(d.updated_at)}</div>
                  </div>
                  <button type="button" className="copy-btn" style={{ padding: '6px 10px', fontSize: 12 }}
                    onClick={() => copyId(d.public_id)}>Copy</button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppChrome>
  );
}
