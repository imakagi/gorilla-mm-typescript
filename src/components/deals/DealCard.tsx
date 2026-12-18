'use client';

import Link from 'next/link';
import type { Deal, UserCard } from '@/shared/types';
import { chainById } from '@/shared/chains';
import { TokenIcon } from '@/components/common/TokenIcon';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedTick } from '@/components/common/VerifiedTick';

export interface ListingImage { data_url: string; caption?: string | null }
export interface DealListing {
  title?: string | null;
  category?: string | null;
  condition?: string | null;
  delivery_method?: string | null;
  delivery_eta_days?: number | null;
  images?: ListingImage[];
}
export interface DealView extends Deal {
  buyer: UserCard;
  seller: UserCard;
  i_am: 'buyer' | 'seller';
  memo?: string | null;
  listing?: DealListing | null;
  cancel_available_at?: string | null;
  dispute_available_until?: string | null;
  arbiter_decision?: string | null;
}
export interface EvidenceItem {
  id: number; kind?: string; body: string; username?: string | null; created_at: string;
}

export function parseDate(s?: string | null): Date | null {
  if (!s) return null;
  const str = String(s);
  const iso = str.includes('T') ? str : str.replace(' ', 'T');
  const d = new Date(/(Z|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : iso + 'Z');
  return Number.isNaN(d.getTime()) ? null : d;
}
export function fmtAmount(s?: string | number | null): string {
  if (s == null || s === '') return '0';
  const str = String(s);
  return str.includes('.') ? str.replace(/0+$/, '').replace(/\.$/, '') : str;
}
export function fmtAgo(ts?: string | null): string {
  const d = parseDate(ts);
  if (!d) return '';
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
  if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
  if (diff < 86400 * 7) return Math.floor(diff / 86400) + 'd ago';
  return d.toLocaleDateString();
}
export function fmtDateTime(ts?: string | null): string {
  const d = parseDate(ts);
  return d ? d.toLocaleString() : '—';
}
export function chainShortLabel(id: string): string {
  const c = chainById(id);
  return c ? c.symbol + ' · ' + (id.split('-')[1] || c.symbol).toUpperCase() : id.toUpperCase();
}

export function DealCard({ deal }: { deal: DealView }) {
  const other = deal.i_am === 'seller' ? deal.buyer : deal.seller;
  return (
    <Link className="deal-row" href={`/deal?id=${encodeURIComponent(deal.public_id)}`}>
      <div className="deal-row-top">
        <div className="deal-counterparty">
          <div className="deal-cp-avatar"><UserAvatar user={other} size={36} /></div>
          <div className="deal-cp-name">
            <span className="name">@{other?.username || '—'}</span>
            {other?.verified && <VerifiedTick size={12} />}
          </div>
        </div>
        <span className="deal-role-tag">{deal.i_am === 'buyer' ? 'You buy' : 'You sell'}</span>
      </div>
      <div className="deal-row-mid">
        <span className="deal-amount" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <TokenIcon chain={deal.chain} size={18} />
          {fmtAmount(deal.amount)}
          <span className="deal-asset">{deal.asset_symbol}</span>
        </span>
        <span className="deal-chain">{chainShortLabel(deal.chain)}</span>
      </div>
      <div className="deal-desc">{deal.description}</div>
      <div className="deal-row-bottom">
        <span className={`status-pill status-${deal.status}`}>{deal.status}</span>
        <span className="deal-time">{fmtAgo(deal.updated_at)}</span>
      </div>
    </Link>
  );
}
export default DealCard;
