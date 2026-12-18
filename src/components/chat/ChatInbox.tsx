'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MessageCircle } from 'lucide-react';
import { apiCall } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { useLiveDeals } from '@/components/providers/LiveDealsProvider';
import { AppChrome } from '@/components/chrome/AppChrome';
import { TokenIcon } from '@/components/common/TokenIcon';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedTick } from '@/components/common/VerifiedTick';
import { CHAINS } from '@/shared/chains';
import { fmtAgo } from '@/components/deals/DealCard';

interface Thread {
  public_id: string;
  other?: { username?: string | null; avatar?: string | null; verified?: boolean };
  amount?: string; asset_symbol?: string; description?: string; status?: string;
  unread?: number; last_msg_at?: string | null; updated_at?: string | null; chain?: string;
}

function guessChain(thread: Thread): string {
  if (thread.chain) return thread.chain;
  const sym = (thread.asset_symbol || '').toUpperCase();
  if (sym === 'GRAM' || sym === 'TON' || sym === '') return 'ton';
  return CHAINS.find((c) => c.symbol === sym)?.id ?? 'ton';
}

export function ChatInbox() {
  const router = useRouter();
  const { user } = useAuth();
  const { t } = useI18n();
  const { toast } = useNotify();
  const { version } = useLiveDeals();
  const [threads, setThreads] = useState<Thread[] | null>(null);

  useEffect(() => {
    if (user && !user.username) {
      toast('Set a username on your profile first.', 'err');
      const id = setTimeout(() => router.replace('/profile'), 1200);
      return () => clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const load = useCallback(async () => {
    const res = await apiCall<{ threads?: Thread[] }>('room', { action: 'chat_inbox' });
    if (!res.success) { toast(res.error || 'Could not load chats.', 'err'); setThreads([]); return; }
    setThreads(res.threads ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (user?.username) load(); }, [user?.username, load, version]);
  useEffect(() => {
    const id = setInterval(() => { if (!document.hidden) load(); }, 30000);
    return () => clearInterval(id);
  }, [load]);

  return (
    <AppChrome active="chat">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('chat.title')}</h1>
          <p className="page-sub">Chat unlocks for each deal once it has been accepted by both parties.</p>
        </div>
      </div>
      {threads === null ? (
        <div className="deals-empty">
          <div className="chat-loading-spinner" style={{ margin: '0 auto 14px' }} />
          <p>{t('chat.loading')}</p>
        </div>
      ) : threads.length === 0 ? (
        <div className="deals-empty">
          <div className="deals-empty-icon"><MessageCircle size={40} aria-hidden /></div>
          <p>{t('chat.empty')}</p>
          <Link href="/dashboard" className="btn-primary">{t('nav.deals')}</Link>
        </div>
      ) : (
        <div className="deals-list">
          {threads.map((thread) => {
            const o = thread.other ?? {};
            return (
              <Link key={thread.public_id} className="deal-row"
                href={`/chat?deal=${encodeURIComponent(thread.public_id)}`}>
                <div className="deal-row-top">
                  <div className="deal-counterparty">
                    <div className="deal-cp-avatar"><UserAvatar user={o} size={36} /></div>
                    <div className="deal-cp-name">
                      <span className="name">@{o.username || '—'}</span>
                      {o.verified && <VerifiedTick size={12} />}
                    </div>
                  </div>
                  {!!thread.unread && thread.unread > 0 && (
                    <span className="deal-role-tag" style={{ background: 'var(--blue)', color: '#fff' }}>
                      {thread.unread} new
                    </span>
                  )}
                </div>
                <div className="deal-row-mid">
                  <span className="deal-amount" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <TokenIcon chain={guessChain(thread)} size={18} />
                    {thread.amount || ''}
                    <span className="deal-asset">{thread.asset_symbol || ''}</span>
                  </span>
                  <span className="deal-chain">{thread.public_id}</span>
                </div>
                <div className="deal-desc">{thread.description || ''}</div>
                <div className="deal-row-bottom">
                  <span className={`status-pill status-${thread.status}`}>{thread.status}</span>
                  <span className="deal-time">{fmtAgo(thread.last_msg_at || thread.updated_at)}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </AppChrome>
  );
}
export default ChatInbox;
