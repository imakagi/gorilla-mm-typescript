'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiCall } from '@/lib/api';
import { useNotify } from '@/components/providers/NotifyProvider';
import type { DealListing, DealView } from './DealCard';
import { ListingFormFields, listingToForm, type ListingFormValue } from './NewDealModal';

const pretty = (map: Record<string, string>, v?: string | null) => (v ? map[v] ?? v : '');
export const prettyCategory = (v?: string | null) => pretty({
  goods: 'Physical goods', services: 'Service', digital: 'Digital product',
  account: 'Account / handle', code: 'Code / repo', other: 'Other',
  physical: 'Physical goods', crypto: 'Crypto',
}, v);
export const prettyCondition = (v?: string | null) => pretty({
  new: 'New / sealed', 'used-likenew': 'Used · like new', 'used-good': 'Used · good',
  'used-fair': 'Used · fair', 'n/a': 'Not applicable', 'like new': 'Like new',
  used: 'Used', digital: 'Digital / N/A',
}, v);
export const prettyDelivery = (v?: string | null) => pretty({
  digital: 'Digital', shipping: 'Shipping', pickup: 'Local pickup',
  inperson: 'In-person', 'n/a': 'Not applicable', instant: 'Instant (digital)', other: 'Other',
}, v);

export function EditListingModal({ open, deal, onClose, onSaved }: {
  open: boolean; deal: DealView; onClose: () => void; onSaved: (l: DealListing) => void;
}) {
  const { toast } = useNotify();
  const [value, setValue] = useState<ListingFormValue>(listingToForm(deal.listing));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) { setValue(listingToForm(deal.listing)); setError(''); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, deal.public_id]);

  if (!open) return null;

  async function save() {
    setError('');
    setBusy(true);
    const res = await apiCall<{ listing?: DealListing }>('deals', {
      action: 'set_listing', public_id: deal.public_id,
      listing: { ...value, title: value.title.trim() },
    });
    setBusy(false);
    if (!res.success) { setError(res.error || 'Could not save.'); return; }
    onSaved(res.listing ?? { ...value });
    onClose();
    toast('Listing saved.', 'ok');
  }

  return (
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Edit listing">
        <div className="modal-head">
          <h3 className="modal-title">Edit listing</h3>
          <button type="button" className="modal-close" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="new-deal-form">
          <ListingFormFields value={value} onChange={setValue} />
          <p className="panel-error">{error}</p>
          <div className="modal-actions">
            <button type="button" className="btn-ghost full" onClick={onClose}>Cancel</button>
            <button type="button" className="btn-primary full" disabled={busy} onClick={save}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DealListingTab({ deal, onListingChange }: {
  deal: DealView; onListingChange: (l: DealListing) => void;
}) {
  const [editing, setEditing] = useState(false);
  const l = deal.listing;
  const iAmSeller = deal.i_am === 'seller';
  const canEdit = iAmSeller && (deal.status === 'proposed' || deal.status === 'accepted');
  const empty = !l || (!l.title && !l.category && !(l.images && l.images.length));

  return (
    <>
      {empty ? (
        <div className="section">
          <h2 className="section-title">Listing details</h2>
          {canEdit ? (
            <>
              <p style={{ color: 'var(--ink-3)', fontSize: 14, lineHeight: 1.5 }}>
                You haven&apos;t added a listing yet. Photos and details build trust with the buyer.
              </p>
              <button type="button" className="btn-outline full" onClick={() => setEditing(true)}>
                + Add listing details
              </button>
            </>
          ) : (
            <p style={{ color: 'var(--ink-3)', fontSize: 14 }}>
              The seller hasn&apos;t added listing details for this deal.
            </p>
          )}
        </div>
      ) : (
        <div className="section">
          <h2 className="section-title">{l.title || 'Listing details'}</h2>
          {l.images && l.images.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
              {l.images.map((img, i) => (
                <a key={i} href={img.data_url} target="_blank" rel="noopener"
                  style={{ display: 'block', width: 140, height: 140, borderRadius: 12, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--card)' }}>
                  <img src={img.data_url} alt={img.caption || ''} loading="lazy"
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                </a>
              ))}
            </div>
          )}
          <div className="deal-meta-grid" style={{ margin: '0 0 8px', padding: 0, background: 'transparent', border: 'none' }}>
            <div className="deal-meta-cell"><div className="deal-meta-label">Category</div><div className="deal-meta-value">{prettyCategory(l.category) || '—'}</div></div>
            <div className="deal-meta-cell"><div className="deal-meta-label">Condition</div><div className="deal-meta-value">{prettyCondition(l.condition) || '—'}</div></div>
            <div className="deal-meta-cell"><div className="deal-meta-label">Delivery</div><div className="deal-meta-value">{prettyDelivery(l.delivery_method) || '—'}</div></div>
            <div className="deal-meta-cell"><div className="deal-meta-label">Within</div>
              <div className="deal-meta-value">{l.delivery_eta_days != null ? `${l.delivery_eta_days} day${l.delivery_eta_days === 1 ? '' : 's'}` : '—'}</div></div>
          </div>
          {canEdit && (
            <button type="button" className="btn-ghost full" style={{ marginTop: 8 }} onClick={() => setEditing(true)}>
              Edit listing
            </button>
          )}
        </div>
      )}
      <EditListingModal open={editing} deal={deal} onClose={() => setEditing(false)} onSaved={onListingChange} />
    </>
  );
}
export default DealListingTab;
