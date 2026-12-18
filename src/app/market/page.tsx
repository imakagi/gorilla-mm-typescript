'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BadgeCheck, Handshake, RotateCcw, Search, ShieldCheck, ShoppingCart, Zap } from 'lucide-react';
import { apiCall, getToken } from '@/lib/api';
import { CHAINS } from '@/shared/chains';
import { useAuth } from '@/components/providers/AuthProvider';
import { useModal } from '@/components/providers/ModalProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { AppChrome } from '@/components/chrome/AppChrome';
import { MarketCard, type MarketListingView } from '@/components/market/MarketCard';
import { PostListingModal, MARKET_CATEGORIES } from '@/components/market/PostListingModal';
import { RequestsModal } from '@/components/market/RequestsModal';
import { RequestMessageModal } from '@/components/market/RequestMessageModal';

const TRUST_ITEMS = [
  { icon: ShieldCheck, label: 'Escrow-protected' },
  { icon: BadgeCheck, label: 'Seller verified on-chain' },
  { icon: Handshake, label: 'Seller picks one buyer' },
  { icon: Zap, label: 'Deal created instantly' },
  { icon: RotateCcw, label: 'Auto-repost on cancel' },
];

export default function MarketPage() {
  const router = useRouter();
  const { user } = useAuth();
  const modal = useModal();
  const { toast } = useNotify();
  const [listings, setListings] = useState<MarketListingView[] | null>(null);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [chain, setChain] = useState('');
  const [postOpen, setPostOpen] = useState(false);
  const [requestsFor, setRequestsFor] = useState<string | null>(null);
  const [requestFor, setRequestFor] = useState<string | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    const res = await apiCall<{ listings?: MarketListingView[] }>('market', { action: 'list' });
    if (!res.success) { toast(res.error || 'Could not load market.', 'err'); setListings([]); return; }
    setListings(res.listings ?? []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const id = setInterval(load, 30000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    const token = getToken();
    if (!token || typeof EventSource === 'undefined') return;
    const sse = new EventSource('/api/notify/stream?token=' + encodeURIComponent(token));
    const onNotif = (e: MessageEvent) => {
      try {
        const n = JSON.parse(e.data) as { kind?: string };
        if (n.kind && n.kind.startsWith('market_')) load();
      } catch { /* ignore */ }
    };
    sse.addEventListener('notification', onNotif);
    return () => sse.close();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.toLowerCase();
    return (listings ?? []).filter((l) => {
      if (category && l.category !== category) return false;
      if (chain && l.chain !== chain) return false;
      if (q) {
        const blob = [l.title, l.description, l.seller?.username, l.category].join(' ').toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  }, [listings, query, category, chain]);

  async function requireUsername(action: string): Promise<boolean> {
    if (!user) { router.push('/login'); return false; }
    if (!user.username) {
      await modal.alert({
        title: 'Username required',
        body: `Set a username on your profile ${action}.`,
        ok: 'Go to profile',
      });
      router.push('/profile');
      return false;
    }
    return true;
  }

  async function openPost() {
    if (await requireUsername('first')) setPostOpen(true);
  }
  async function openRequest(id: string) {
    if (await requireUsername('before sending deal requests')) setRequestFor(id);
  }

  async function withdraw(reqId: string) {
    const ok = await modal.confirm({
      title: 'Withdraw request?',
      body: 'Your deal request on this listing will be cancelled.',
      ok: 'Withdraw', cancel: 'Keep',
    });
    if (!ok) return;
    const res = await apiCall('market', { action: 'cancel_request', request_public_id: reqId });
    if (!res.success) { toast(res.error || 'Could not withdraw.', 'err'); return; }
    toast('Request withdrawn.', 'ok');
    load();
  }

  async function cancelPost(listingId: string) {
    const repost = await modal.confirm({
      title: 'Cancel listing?',
      body: 'All pending requests will be declined. Auto re-post will put it back on the market instantly.',
      ok: 'Cancel & re-post', cancel: 'Just cancel',
    });
    let autoRepost = false;
    if (repost) {
      autoRepost = true;
    } else {
      const sure = await modal.confirm({
        title: 'Remove from market?',
        body: 'The listing will be removed and all pending requests declined.',
        ok: 'Yes, remove', cancel: 'Keep listing',
      });
      if (!sure) return;
    }
    const res = await apiCall<{ message?: string }>('market', {
      action: 'cancel_post', public_id: listingId, auto_repost: autoRepost,
    });
    if (!res.success) { toast(res.error || 'Could not cancel.', 'err'); return; }
    toast(res.message || 'Listing cancelled.', 'ok');
    load();
  }

  return (
    <AppChrome active="market">
      <div className="market-topbar">
        <div>
          <h1 className="page-title">Open Market</h1>
          <p className="page-sub market-intro">
            Public deal listings with on-chain escrow. One seller, one accepted buyer — secured by smart contract.
          </p>
        </div>
        <button type="button" className="btn-primary" onClick={openPost}>+ Post a deal</button>
      </div>

      <div className="market-trust">
        {TRUST_ITEMS.map(({ icon: Icon, label }) => (
          <span key={label} className="market-trust-item"><Icon size={14} aria-hidden /> {label}</span>
        ))}
      </div>

      <div className="market-controls">
        <div className="market-search">
          <Search size={16} aria-hidden />
          <input type="search" value={search} placeholder="Search listings…"
            aria-label="Search listings"
            onChange={(e) => {
              setSearch(e.target.value);
              if (searchTimer.current) clearTimeout(searchTimer.current);
              searchTimer.current = setTimeout(() => setQuery(e.target.value), 220);
            }} />
        </div>
        <select className="market-sel" value={category} aria-label="Category"
          onChange={(e) => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {MARKET_CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select className="market-sel" value={chain} aria-label="Chain"
          onChange={(e) => setChain(e.target.value)}>
          <option value="">All chains</option>
          {CHAINS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </div>

      {listings === null ? (
        <div className="market-loading">
          <div className="chat-loading-spinner" style={{ margin: '0 auto 14px' }} />
          <p>Loading market…</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="market-empty">
          <div className="market-empty-icon"><ShoppingCart size={40} aria-hidden /></div>
          <div className="market-empty-title">No listings yet</div>
          <p>Be the first to post a deal on the open market.</p>
          <button type="button" className="btn-primary" onClick={openPost}>Post a deal</button>
        </div>
      ) : (
        <div className="market-grid">
          {filtered.map((l) => (
            <MarketCard key={l.public_id} listing={l} user={user}
              onRequest={openRequest}
              onWithdraw={(reqId) => withdraw(reqId)}
              onViewRequests={setRequestsFor}
              onCancelPost={cancelPost} />
          ))}
        </div>
      )}

      <PostListingModal open={postOpen} onClose={() => setPostOpen(false)} onPosted={load} />
      <RequestsModal listingId={requestsFor} onClose={() => setRequestsFor(null)} />
      <RequestMessageModal listingId={requestFor} onClose={() => setRequestFor(null)} onSent={load} />
    </AppChrome>
  );
}
