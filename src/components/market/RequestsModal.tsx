'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { X } from 'lucide-react';
import { apiCall } from '@/lib/api';
import { useModal } from '@/components/providers/ModalProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { fmtAgo } from '@/components/deals/DealCard';

interface Req {
  public_id: string; buyer_username?: string; buyer_verified?: boolean;
  message?: string; status: string; deal_id?: string | null; created_at: string;
}

export function RequestsModal({ listingId, onClose }: {
  listingId: string | null; onClose: () => void;
}) {
  const router = useRouter();
  const modal = useModal();
  const { toast } = useNotify();
  const [requests, setRequests] = useState<Req[] | null>(null);
  const [title, setTitle] = useState('Deal Requests');
  const [error, setError] = useState('');
  const [accepting, setAccepting] = useState('');

  const load = useCallback(async () => {
    if (!listingId) return;
    setRequests(null); setError(''); setTitle('Deal Requests');
    const res = await apiCall<{ listing?: { title?: string }; requests?: Req[] }>('market', {
      action: 'listing_requests', public_id: listingId,
    });
    if (!res.success) { setError(res.error || 'Error'); setRequests([]); return; }
    if (res.listing?.title) setTitle(`Deal Requests — ${res.listing.title}`);
    setRequests(res.requests ?? []);
  }, [listingId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!listingId) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [listingId, onClose]);

  if (!listingId) return null;

  async function accept(r: Req) {
    const ok = await modal.confirm({
      title: `Accept @${r.buyer_username}?`,
      body: 'An escrow deal will be created immediately on-chain. All other requests will be declined and this listing closed.',
      ok: 'Accept & create deal', cancel: 'Not now',
    });
    if (!ok) return;
    setAccepting(r.public_id);
    const res = await apiCall<{ deal_public_id?: string }>('market', {
      action: 'accept_request', request_public_id: r.public_id,
    });
    setAccepting('');
    if (!res.success || !res.deal_public_id) {
      toast(res.error || 'Could not accept request.', 'err');
      return;
    }
    toast('Deal created! Redirecting…', 'ok');
    onClose();
    setTimeout(() => router.push(`/deal?id=${encodeURIComponent(res.deal_public_id!)}`), 700);
  }

  return (
    <div className="m-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="m-modal req-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="m-modal-head">
          <h3 className="m-modal-title">{title}</h3>
          <button type="button" className="m-modal-close" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="m-modal-body">
          <p className="req-msg-body">
            Accept exactly one buyer — a notarized escrow deal is created instantly and all other requests are declined.
          </p>
          {requests === null ? (
            <div className="req-empty">Loading…</div>
          ) : error ? (
            <div className="req-empty" style={{ color: 'var(--red)' }}>{error}</div>
          ) : requests.length === 0 ? (
            <div className="req-empty">No requests yet. Share your listing to attract buyers.</div>
          ) : requests.map((r) => (
            <div key={r.public_id} className="req-row">
              <div className="req-info">
                <div className="req-buyer">
                  @{r.buyer_username || '?'}
                  {r.buyer_verified && <span className="req-verified">✓</span>}
                </div>
                <div className="req-time">{fmtAgo(r.created_at)}</div>
                {r.message && <div className="req-msg">&ldquo;{r.message}&rdquo;</div>}
              </div>
              <div className="req-actions">
                {r.status === 'pending' ? (
                  <button type="button" className="mcard-deal-btn"
                    style={{ fontSize: 12, padding: '7px 14px' }}
                    disabled={accepting === r.public_id} onClick={() => accept(r)}>
                    {accepting === r.public_id ? 'Creating deal…' : 'Accept'}
                  </button>
                ) : (
                  <span className={`mcard-status-pill pill-${r.status}`}>{r.status}</span>
                )}
                {r.status === 'accepted' && r.deal_id && (
                  <Link href={`/deal?id=${encodeURIComponent(r.deal_id)}`} className="mcard-outline-btn"
                    style={{ fontSize: 12 }}>Open deal →</Link>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
export default RequestsModal;
