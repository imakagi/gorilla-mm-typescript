'use client';

import Link from 'next/link';
import { Box, CheckCircle2, Disc3, KeyRound, ShieldCheck, ShoppingCart, Wrench } from 'lucide-react';
import { chainById } from '@/shared/chains';
import type { AuthUser } from '@/shared/types';
import { fmtAgo } from '@/components/deals/DealCard';

export interface MarketListingView {
  public_id: string;
  seller?: { username?: string | null; avatar?: string | null; verified?: boolean };
  chain: string; asset_symbol?: string; amount: string;
  title?: string; description: string; category?: string;
  condition?: string; condition_val?: string;
  delivery_method?: string; delivery_eta?: number | null; delivery_eta_days?: number | null;
  status: string; request_count?: number; pending_requests?: number;
  images?: Array<{ data_url: string }>;
  my_request?: { public_id: string; status: string; deal_id?: string | null } | null;
  created_at: string;
  [key: string]: unknown;
}

function formatAmt(s?: string): string {
  if (!s) return '0';
  const f = parseFloat(s);
  if (Number.isNaN(f)) return String(s);
  return f.toLocaleString('en-US', { maximumFractionDigits: 8, useGrouping: false });
}

const CAT_ICONS: Record<string, typeof Box> = {
  digital: Disc3, physical: Box, services: Wrench, crypto: KeyRound,
};

export function MarketCard({ listing: l, user, onRequest, onWithdraw, onViewRequests, onCancelPost }: {
  listing: MarketListingView;
  user: AuthUser | null;
  onRequest: (id: string) => void;
  onWithdraw: (reqId: string, listingId: string) => void;
  onViewRequests: (id: string) => void;
  onCancelPost: (id: string) => void;
}) {
  const seller = l.seller ?? {};
  const isSeller = !!(user?.username && seller.username
    && seller.username.toLowerCase() === user.username.toLowerCase());
  const CatIcon = CAT_ICONS[l.category ?? ''] ?? ShoppingCart;
  const condition = l.condition || l.condition_val;
  const eta = l.delivery_eta ?? l.delivery_eta_days;
  const tags = [condition, l.delivery_method].filter(Boolean) as string[];
  const myReq = l.my_request;

  let action;
  if (l.status !== 'open') {
    action = <span className={`mcard-status-pill pill-${l.status}`}>{l.status}</span>;
  } else if (!user) {
    action = <Link href="/login" className="mcard-deal-btn" style={{ textDecoration: 'none', display: 'inline-block' }}>Sign in to deal</Link>;
  } else if (isSeller) {
    const cnt = l.pending_requests || 0;
    action = (
      <>
        <button type="button" className="mcard-deal-btn" onClick={() => onViewRequests(l.public_id)}>
          {cnt} request{cnt !== 1 ? 's' : ''}
        </button>
        <button type="button" className="mcard-outline-btn danger" onClick={() => onCancelPost(l.public_id)}>
          Cancel
        </button>
      </>
    );
  } else if (myReq && myReq.status === 'pending') {
    action = (
      <>
        <span className="mcard-status-pill pill-pending">Requested</span>
        <button type="button" className="mcard-outline-btn"
          onClick={() => onWithdraw(myReq.public_id, l.public_id)}>Withdraw</button>
      </>
    );
  } else if (myReq && myReq.status === 'accepted' && myReq.deal_id) {
    action = (
      <Link href={`/deal?id=${encodeURIComponent(myReq.deal_id)}`} className="mcard-deal-btn"
        style={{ textDecoration: 'none', display: 'inline-block' }}>Open deal</Link>
    );
  } else {
    action = (
      <button type="button" className="mcard-deal-btn" onClick={() => onRequest(l.public_id)}>
        I want this deal
      </button>
    );
  }

  return (
    <div className="mcard">
      <div className="mcard-imgs">
        {l.images && l.images.length > 0 ? (
          <>
            <img src={l.images[0].data_url} alt="" loading="lazy" />
            {l.images.length > 1 && <span className="mcard-img-count">1 / {l.images.length}</span>}
          </>
        ) : (
          <div className="mcard-noimg"><CatIcon size={40} aria-hidden /></div>
        )}
        {l.status !== 'open' && <div className={`mcard-ribbon ${l.status}`}>{l.status}</div>}
      </div>
      <div className="mcard-body">
        <div className="mcard-seller">
          <div className="mcard-avatar">
            {seller.avatar
              ? <img src={seller.avatar} alt="" />
              : <div className="mcard-avatar-init">{(seller.username || '?')[0].toUpperCase()}</div>}
          </div>
          <span className="mcard-seller-name">@{seller.username || '?'}</span>
          {seller.verified && (
            <span className="mcard-verified" title="Verified"><CheckCircle2 size={14} /></span>
          )}
          {l.category && <span className="mcard-category">{l.category}</span>}
        </div>
        {l.title && <h3 className="mcard-title">{l.title}</h3>}
        <div className="mcard-price">
          <span className="mcard-price-amount">{formatAmt(l.amount)}</span>
          <span className="mcard-price-sym">{l.asset_symbol || 'GRAM'}</span>
          <span className="mcard-price-chain">
            {chainById(l.chain)?.label || l.chain || ''}
            {eta ? <span style={{ fontSize: 11, color: 'var(--ink-4)' }}> · est. {eta}d delivery</span> : null}
          </span>
        </div>
        <p className="mcard-desc">{l.description}</p>
        {tags.length > 0 && (
          <div className="mcard-tags">
            {tags.map((tag) => <span key={tag} className="mcard-tag">{tag}</span>)}
          </div>
        )}
        <div className="mcard-escrow">
          <ShieldCheck size={12} /> Escrow-protected · Smart contract secured
        </div>
        <div className="mcard-footer">
          <div>
            <div className="mcard-time">{fmtAgo(l.created_at)}</div>
            {!!l.request_count && l.request_count > 0 && (
              <div className="mcard-req-count">{l.request_count} interested</div>
            )}
          </div>
          <div className="mcard-actions">{action}</div>
        </div>
      </div>
    </div>
  );
}
export default MarketCard;
