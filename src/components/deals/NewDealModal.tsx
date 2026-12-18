'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronDown, X } from 'lucide-react';
import { apiCall } from '@/lib/api';
import { CHAINS } from '@/shared/chains';
import { useI18n } from '@/components/providers/I18nProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { compressImage } from '@/lib/image';
import { generateClientSeed } from '@/lib/crypto/seeds';
import { ensureSigningKey, signDealTerms } from '@/lib/crypto/e2e';
import type { DealListing, ListingImage } from './DealCard';

export const LISTING_CATEGORIES: Array<[string, string]> = [
  ['goods', 'Physical goods'], ['services', 'Service / freelance'], ['digital', 'Digital product'],
  ['account', 'Account / handle'], ['code', 'Code / repo'], ['other', 'Other'],
];
export const LISTING_CONDITIONS: Array<[string, string]> = [
  ['new', 'New / sealed'], ['used-likenew', 'Used · like new'], ['used-good', 'Used · good'],
  ['used-fair', 'Used · fair'], ['n/a', 'Not applicable'],
];
export const LISTING_DELIVERY: Array<[string, string]> = [
  ['digital', 'Digital (file/link/code)'], ['shipping', 'Physical shipping'],
  ['pickup', 'Local pickup'], ['inperson', 'In-person handoff'], ['n/a', 'Not applicable'],
];

export interface ListingFormValue {
  title: string; category: string; condition: string; delivery_method: string;
  delivery_eta_days: number | null; images: ListingImage[];
}
export function listingToForm(l?: DealListing | null): ListingFormValue {
  return {
    title: l?.title ?? '', category: l?.category ?? '', condition: l?.condition ?? '',
    delivery_method: l?.delivery_method ?? '',
    delivery_eta_days: l?.delivery_eta_days ?? null,
    images: (l?.images ?? []).map((im) => ({ data_url: im.data_url, caption: im.caption ?? null })),
  };
}

export function ListingFormFields({ value, onChange }: {
  value: ListingFormValue; onChange: (v: ListingFormValue) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const { toast } = useNotify();
  const set = (patch: Partial<ListingFormValue>) => onChange({ ...value, ...patch });

  async function addFiles(files: FileList | null) {
    if (!files) return;
    const images = [...value.images];
    for (const f of Array.from(files)) {
      if (images.length >= 8) { toast('Maximum 8 photos.', 'err'); break; }
      if (!f.type.startsWith('image/')) continue;
      try {
        const dataUrl = await compressImage(f, 1280, 0.82);
        images.push({ data_url: dataUrl, caption: null });
      } catch { /* skip bad image */ }
    }
    set({ images });
  }

  const select = (label: string, key: 'category' | 'condition' | 'delivery_method', opts: Array<[string, string]>) => (
    <div className="field-group">
      <label className="field-lbl">{label}</label>
      <select className="raw-input" value={value[key]} onChange={(e) => set({ [key]: e.target.value })}>
        <option value="">— pick one —</option>
        {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );

  return (
    <>
      <div className="field-group">
        <label className="field-lbl">Title</label>
        <input className="raw-input" type="text" value={value.title} maxLength={120}
          placeholder="e.g. iPhone 14 Pro 256GB · sealed"
          onChange={(e) => set({ title: e.target.value })} />
      </div>
      {select('Category', 'category', LISTING_CATEGORIES)}
      {select('Condition', 'condition', LISTING_CONDITIONS)}
      {select('Delivery method', 'delivery_method', LISTING_DELIVERY)}
      <div className="field-group">
        <label className="field-lbl">Delivery within (days)</label>
        <input className="raw-input mono" type="text" inputMode="numeric" placeholder="e.g. 3"
          value={value.delivery_eta_days ?? ''}
          onChange={(e) => set({ delivery_eta_days: e.target.value.trim() === '' ? null : parseInt(e.target.value, 10) || null })} />
      </div>
      <div className="field-group">
        <label className="field-lbl">Photos (up to 8)</label>
        <input ref={fileRef} type="file" accept="image/*" multiple style={{ display: 'none' }}
          onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
        <button type="button" className="btn-outline full" style={{ marginBottom: 8 }}
          onClick={() => fileRef.current?.click()}>+ Add photos</button>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {value.images.map((img, idx) => (
            <div key={idx} style={{ position: 'relative', width: 80, height: 80, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--line)', background: 'var(--card)' }}>
              <img src={img.data_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
              <button type="button" aria-label="Remove photo"
                onClick={() => set({ images: value.images.filter((_, i) => i !== idx) })}
                style={{ position: 'absolute', top: 2, right: 2, width: 22, height: 22, borderRadius: '50%', background: 'rgba(0,0,0,0.65)', border: 'none', color: '#fff', fontSize: 14, lineHeight: 1, cursor: 'pointer', padding: 0 }}>
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

type CreateRes = { public_id?: string; canonical_doc?: string };

export function NewDealModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { t } = useI18n();
  const [role, setRole] = useState<'buyer' | 'seller'>('buyer');
  const [counter, setCounter] = useState('');
  const [chain, setChain] = useState(CHAINS[0]?.id ?? 'ton');
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [listingOpen, setListingOpen] = useState(false);
  const [listing, setListing] = useState<ListingFormValue>(listingToForm(null));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const counterRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setRole('buyer'); setCounter(''); setAmount(''); setDesc(''); setError(''); setBusy('');
    setListing(listingToForm(null)); setListingOpen(false);
    setChain(CHAINS[0]?.id ?? 'ton');
    setTimeout(() => counterRef.current?.focus(), 100);
  }, [open]);

  if (!open) return null;

  async function create() {
    setError('');
    const counterUsername = counter.trim().replace(/^@+/, '');
    const amt = amount.trim().replace(/\s+/g, '').replace(',', '.');
    if (!counterUsername) { setError('Enter their username.'); return; }
    if (!amt || Number.isNaN(+amt) || +amt <= 0) { setError('Enter a valid amount.'); return; }
    if (!desc.trim()) { setError("Describe what's being delivered."); return; }
    setBusy('Creating…');
    let clientSeed = '';
    try { clientSeed = generateClientSeed(); } catch { clientSeed = ''; }
    const res = await apiCall<CreateRes>('deals', {
      action: 'create',
      counter_username: counterUsername,
      role, chain, amount: amt,
      seller_address: '',
      description: desc.trim(),
      client_seed: clientSeed,
      listing: role === 'seller' ? { ...listing, title: listing.title.trim(), images: listing.images.slice(0, 8) } : null,
    });
    if (!res.success || !res.public_id) {
      setBusy('');
      setError(res.error || 'Could not create deal.');
      return;
    }
    setBusy('Signing…');
    try {
      await ensureSigningKey();
      if (res.canonical_doc) await signDealTerms(res.public_id, res.canonical_doc);
    } catch { /* deal page offers Sign terms */ }
    setBusy('');
    onClose();
    router.push(`/deal?id=${encodeURIComponent(res.public_id)}`);
  }

  return (
    <div className="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label={t('nd.title')}>
        <div className="modal-head">
          <h3 className="modal-title">{t('nd.title')}</h3>
          <button type="button" className="modal-close" aria-label={t('common.close')} onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <p className="modal-subtitle">{t('nd.subtitle')}</p>
        <div className="new-deal-form">
          <div className="field-group">
            <label className="field-lbl">{t('nd.lbl.role')}</label>
            <div className="role-pick">
              <button type="button" className={`role-pick-btn${role === 'buyer' ? ' active' : ''}`} onClick={() => setRole('buyer')}>
                <span className="role-pick-icon">☚</span>
                <span className="role-pick-name">{t('nd.role.buy')}</span>
                <span className="role-pick-sub">{t('nd.role.buy.sub')}</span>
              </button>
              <button type="button" className={`role-pick-btn${role === 'seller' ? ' active' : ''}`} onClick={() => setRole('seller')}>
                <span className="role-pick-icon">☛</span>
                <span className="role-pick-name">{t('nd.role.sell')}</span>
                <span className="role-pick-sub">{t('nd.role.sell.sub')}</span>
              </button>
            </div>
          </div>
          <div className="field-group">
            <label className="field-lbl">{t('nd.lbl.counter')}</label>
            <div className="input-row">
              <span className="input-pre">@</span>
              <input ref={counterRef} className="raw-input" type="text" value={counter}
                onChange={(e) => setCounter(e.target.value)}
                placeholder={t('nd.ph.counter')} autoComplete="off" />
            </div>
          </div>
          <div className="field-group">
            <label className="field-lbl">{t('nd.lbl.chain')}</label>
            <select className="raw-input" value={chain} onChange={(e) => setChain(e.target.value)}>
              {CHAINS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </div>
          <div className="field-group">
            <label className="field-lbl">{t('nd.lbl.amount')}</label>
            <input className="raw-input mono" type="text" value={amount} inputMode="decimal"
              onChange={(e) => setAmount(e.target.value)} placeholder={t('nd.ph.amount')} />
          </div>
          <div className="field-group">
            <label className="field-lbl">{t('nd.lbl.desc')}</label>
            <textarea className="raw-input" value={desc} maxLength={500}
              onChange={(e) => setDesc(e.target.value)} placeholder={t('nd.ph.desc')} />
          </div>

          {role === 'seller' && (
            <div>
              <div className="field-group" style={{ marginBottom: 8 }}>
                <button type="button" className="btn-ghost full"
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', textAlign: 'left', fontWeight: 600 }}
                  onClick={() => setListingOpen((v) => !v)}>
                  <span>ↂ Listing details (recommended)</span>
                  <ChevronDown size={16} style={{ transition: 'transform 200ms', transform: listingOpen ? 'rotate(180deg)' : undefined }} />
                </button>
              </div>
              {listingOpen && (
                <div style={{ padding: '0 0 4px 14px', borderLeft: '2px solid var(--line)', marginLeft: 6 }}>
                  <ListingFormFields value={listing} onChange={setListing} />
                </div>
              )}
            </div>
          )}

          <p className="panel-error">{error}</p>
          <div className="modal-actions">
            <button type="button" className="btn-ghost full" onClick={onClose}>{t('nd.btn.cancel')}</button>
            <button type="button" className="btn-primary full" disabled={!!busy} onClick={create}>
              {busy || t('nd.btn.create')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
export default NewDealModal;
