'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, X } from 'lucide-react';
import { apiCall } from '@/lib/api';
import { CHAINS, chainById } from '@/shared/chains';
import { useNotify } from '@/components/providers/NotifyProvider';
import { compressImage, fileToDataUrl, validateImageDataUrl } from '@/lib/image';

export const MARKET_CATEGORIES: Array<[string, string]> = [
  ['digital', 'Digital'], ['physical', 'Physical'], ['services', 'Services'],
  ['crypto', 'Crypto'], ['other', 'Other'],
];
export const MARKET_CONDITIONS: Array<[string, string]> = [
  ['new', 'New / sealed'], ['like new', 'Like new'], ['used', 'Used'], ['digital', 'Digital / N/A'],
];
export const MARKET_DELIVERY: Array<[string, string]> = [
  ['instant', 'Instant (digital)'], ['shipping', 'Shipping'],
  ['pickup', 'Local pickup'], ['other', 'Other'],
];

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

async function magicBytesOk(file: File): Promise<boolean> {
  if (!ALLOWED_MIME.includes(file.type)) return false;
  try {
    const dataUrl = await fileToDataUrl(file);
    return !!(await validateImageDataUrl(dataUrl));
  } catch {
    return false;
  }
}

export function PostListingModal({ open, onClose, onPosted }: {
  open: boolean; onClose: () => void; onPosted: () => void;
}) {
  const { toast } = useNotify();
  const [title, setTitle] = useState('');
  const [chain, setChain] = useState(CHAINS[0]?.id ?? 'ton');
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [category, setCategory] = useState('');
  const [condition, setCondition] = useState('');
  const [delivery, setDelivery] = useState('');
  const [eta, setEta] = useState('');
  const [autoRepost, setAutoRepost] = useState(false);
  const [images, setImages] = useState<Array<{ data_url: string }>>([]);
  const [error, setError] = useState('');
  const [fieldErr, setFieldErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const zoneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(''); setAmount(''); setDesc(''); setCategory(''); setCondition('');
    setDelivery(''); setEta(''); setAutoRepost(false); setImages([]);
    setError(''); setFieldErr(''); setChain(CHAINS[0]?.id ?? 'ton');
    setTimeout(() => titleRef.current?.focus(), 80);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function addFiles(files: FileList | null) {
    if (!files) return;
    const next = [...images];
    let rejected = 0;
    for (const f of Array.from(files)) {
      if (next.length >= 8) { toast('Max 8 photos allowed.', 'err'); break; }
      if (!(await magicBytesOk(f))) { rejected++; continue; }
      try {
        next.push({ data_url: await compressImage(f, 1200, 0.8) });
      } catch { rejected++; }
    }
    if (rejected > 0) {
      toast(`${rejected} file${rejected > 1 ? 's' : ''} rejected — only JPEG, PNG, WebP or GIF allowed.`, 'err');
    }
    setImages(next);
  }

  function fail(field: string, msg: string) {
    setFieldErr(field);
    setError(msg);
  }

  async function submit() {
    setError(''); setFieldErr('');
    const amt = amount.trim().replace(',', '.');
    if (!chain) return fail('chain', 'Select a chain.');
    if (!title.trim()) return fail('title', 'Title is required.');
    if (!amt || Number.isNaN(+amt) || +amt <= 0) return fail('amount', 'Enter a valid price.');
    if (!desc.trim()) return fail('desc', 'Description is required.');
    if (!category) return fail('category', 'Select a category.');
    if (!condition) return fail('condition', 'Select a condition.');
    if (!delivery) return fail('delivery', 'Select a delivery method.');
    if (eta.trim() === '' || Number.isNaN(+eta) || +eta < 0) {
      return fail('eta', 'Enter delivery ETA in days (0 for instant).');
    }
    if (images.length === 0) {
      setFieldErr('images');
      setError('At least one photo is required.');
      zoneRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    setBusy(true);
    const res = await apiCall('market', {
      action: 'post',
      chain, amount: amt,
      asset_symbol: chainById(chain)?.symbol || 'GRAM',
      description: desc.trim(),
      title: title.trim(),
      category, condition,
      delivery_method: delivery,
      delivery_eta_days: eta ? parseInt(eta, 10) : null,
      auto_repost: autoRepost,
      images: images.slice(0, 8),
    });
    setBusy(false);
    if (!res.success) { setError(res.error || 'Could not post listing.'); return; }
    toast('Listing posted to the open market!', 'ok');
    onClose();
    onPosted();
  }

  const errStyle = (field: string) =>
    fieldErr === field ? { borderColor: 'var(--red, #ff4d4f)' } : undefined;
  const selectField = (
    label: string, field: string, value: string,
    set: (v: string) => void, placeholder: string, opts: Array<[string, string]>,
  ) => (
    <div className="m-field">
      <label className="m-label">{label} <span className="req">*</span></label>
      <select className="m-select" style={errStyle(field)} value={value}
        onChange={(e) => { set(e.target.value); setFieldErr(''); }}>
        <option value="">{placeholder}</option>
        {opts.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );

  return (
    <div className="m-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="m-modal" role="dialog" aria-modal="true" aria-label="Post to Open Market">
        <div className="m-modal-head">
          <h3 className="m-modal-title">Post to Open Market</h3>
          <button type="button" className="m-modal-close" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="m-modal-body">
          <div className="m-escrow-info">
            <b>Escrow-protected deal.</b> When you accept a buyer, Gorilla MM creates a notarized
            escrow deal on-chain. The buyer pays into the smart contract; funds release only when
            you both confirm delivery.
          </div>
          <div className="m-field">
            <label className="m-label">Title <span className="req">*</span></label>
            <input ref={titleRef} className="m-input" style={errStyle('title')} type="text"
              value={title} maxLength={120} onChange={(e) => { setTitle(e.target.value); setFieldErr(''); }} />
          </div>
          <div className="m-row">
            <div className="m-field">
              <label className="m-label">Chain <span className="req">*</span></label>
              <select className="m-select" style={errStyle('chain')} value={chain}
                onChange={(e) => setChain(e.target.value)}>
                {CHAINS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </div>
            <div className="m-field">
              <label className="m-label">Price <span className="req">*</span></label>
              <input className="m-input mono" style={errStyle('amount')} type="text" inputMode="decimal"
                value={amount} placeholder="0.00"
                onChange={(e) => { setAmount(e.target.value); setFieldErr(''); }} />
            </div>
          </div>
          <div className="m-field">
            <label className="m-label">Description <span className="req">*</span></label>
            <textarea className="m-textarea" style={errStyle('desc')} value={desc} maxLength={400}
              onChange={(e) => { setDesc(e.target.value); setFieldErr(''); }} />
            <div style={{ textAlign: 'right', fontSize: 11, color: 'var(--ink-4)' }}>
              <span>{desc.length}</span>/400
            </div>
          </div>
          <div className="m-row">
            {selectField('Category', 'category', category, setCategory, 'Select category', MARKET_CATEGORIES)}
            {selectField('Condition', 'condition', condition, setCondition, 'Select condition', MARKET_CONDITIONS)}
          </div>
          <div className="m-row">
            {selectField('Delivery', 'delivery', delivery, setDelivery, 'Select delivery method', MARKET_DELIVERY)}
            <div className="m-field">
              <label className="m-label">ETA (days) <span className="req">*</span></label>
              <input className="m-input mono" style={errStyle('eta')} type="text" inputMode="numeric"
                value={eta} placeholder="e.g. 3"
                onChange={(e) => { setEta(e.target.value); setFieldErr(''); }} />
            </div>
          </div>
          <div className="m-field">
            <label className="m-label">Photos <span className="req">*</span> (1–8 images · JPEG, PNG, WebP, GIF)</label>
            <div ref={zoneRef} className="m-img-zone" role="button" tabIndex={0}
              style={fieldErr === 'images' ? { borderColor: 'var(--red, #ff4d4f)', background: 'rgba(255,77,79,.04)' } : undefined}
              onClick={() => fileRef.current?.click()}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click(); }}>
              <Camera size={22} aria-hidden /> Click to add photos
              <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>min. 1 required</span>
            </div>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif"
              multiple style={{ display: 'none' }}
              onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            {images.length > 0 && (
              <div className="m-img-thumbs">
                {images.map((img, idx) => (
                  <div key={idx} className="m-thumb">
                    <img src={img.data_url} alt="" />
                    <button type="button" className="m-thumb-del" aria-label="Remove photo"
                      onClick={() => setImages(images.filter((_, i) => i !== idx))}>
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="m-toggle-row">
            <label className="m-toggle-label" htmlFor="post-autorepost">
              <b>Auto re-post if cancelled</b>
              <span>If you cancel this listing, it automatically re-appears on the market with a fresh ID.</span>
            </label>
            <input id="post-autorepost" type="checkbox" checked={autoRepost}
              onChange={(e) => setAutoRepost(e.target.checked)} />
          </div>
          <p className="m-error">{error}</p>
        </div>
        <div className="m-modal-foot">
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={submit}>
            {busy ? 'Posting…' : 'Post to market'}
          </button>
        </div>
      </div>
    </div>
  );
}
export default PostListingModal;
