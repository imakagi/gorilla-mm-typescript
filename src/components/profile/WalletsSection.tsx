'use client';

import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiCall } from '@/lib/api';
import { CHAINS, chainById } from '@/shared/chains';
import { useI18n } from '@/components/providers/I18nProvider';
import { useModal } from '@/components/providers/ModalProvider';
import { useNotify } from '@/components/providers/NotifyProvider';

interface Wallet {
  id: number; chain: string; address: string; label?: string | null; is_default?: boolean | number;
}

function shorten(s: string, head = 8, tail = 6): string {
  return !s || s.length <= head + tail + 2 ? s : s.slice(0, head) + '…' + s.slice(-tail);
}
function chainLabel(id: string): string {
  const c = chainById(id);
  return c ? c.symbol + ' · ' + (id.includes('-') ? id.split('-')[1].toUpperCase() : c.symbol) : id;
}

export function WalletsSection() {
  const { t } = useI18n();
  const modal = useModal();
  const { toast } = useNotify();
  const [wallets, setWallets] = useState<Wallet[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [chain, setChain] = useState(CHAINS[0]?.id ?? 'ton');
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await apiCall<{ wallets?: Wallet[] }>('wallets', { action: 'list' });
    if (!res.success) { setLoadError(true); setWallets([]); return; }
    setLoadError(false);
    setWallets(res.wallets ?? []);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function add() {
    setError('');
    if (!address.trim()) { setError('Paste an address.'); return; }
    setBusy(true);
    const res = await apiCall('wallets', {
      action: 'add', chain, address: address.trim(), label: label.trim(),
    });
    setBusy(false);
    if (!res.success) { setError(res.error || 'Could not add.'); return; }
    setAddress(''); setLabel('');
    toast('Wallet added', 'ok');
    load();
  }

  async function remove(w: Wallet) {
    const ok = await modal.confirm({
      title: 'Remove wallet?', body: 'This wallet will be removed from your account.',
      ok: 'Remove', cancel: 'Keep',
    });
    if (!ok) return;
    const res = await apiCall('wallets', { action: 'remove', id: w.id });
    if (!res.success) { toast(res.error || 'Could not remove.', 'err'); return; }
    toast('Wallet removed', 'ok');
    load();
  }

  async function makeDefault(w: Wallet) {
    const res = await apiCall('wallets', { action: 'set_default', id: w.id });
    if (!res.success) { toast(res.error || 'Could not set default.', 'err'); return; }
    toast('Default wallet updated', 'ok');
    load();
  }

  return (
    <section className="section">
      <h2 className="section-title">{t('profile.section.wallets')}</h2>
      <p className="section-sub">{t('profile.wallets.sub')}</p>
      <div className="wallet-list">
        {wallets === null ? (
          <div className="wallet-empty">{t('common.loading')}</div>
        ) : loadError ? (
          <div className="wallet-empty">Could not load wallets.</div>
        ) : wallets.length === 0 ? (
          <div className="wallet-empty">No saved wallets yet. Add one below to speed up new deals.</div>
        ) : wallets.map((w) => (
          <div key={w.id} className="wallet-item">
            <span className="wallet-chain-pill">{chainLabel(w.chain)}</span>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span className="wallet-addr" title={w.address}>{shorten(w.address)}</span>
              {(w.label || w.is_default) && (
                <span className="wallet-label">
                  {w.label}{w.label && w.is_default ? ' · default' : w.is_default ? 'default' : ''}
                </span>
              )}
            </div>
            {!w.is_default && (
              <button type="button" className="btn-ghost" style={{ fontSize: 12, padding: '6px 10px' }}
                onClick={() => makeDefault(w)}>Make default</button>
            )}
            <button type="button" className="wallet-del" title="Remove" aria-label="Remove wallet"
              onClick={() => remove(w)}><X size={14} /></button>
          </div>
        ))}
      </div>
      <div className="divider" />
      <div className="field-group">
        <label className="field-lbl">{t('profile.lbl.add.wallet')}</label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 8 }}>
          <select className="raw-input" value={chain} onChange={(e) => setChain(e.target.value)}>
            {CHAINS.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <input className="raw-input mono" type="text" value={address} placeholder="paste address"
            autoComplete="off" spellCheck={false} onChange={(e) => setAddress(e.target.value)} />
          <input className="raw-input" type="text" value={label} maxLength={60}
            placeholder="Label (optional, e.g. Main Trust Wallet)"
            onChange={(e) => setLabel(e.target.value)} />
        </div>
      </div>
      <p className="panel-error">{error}</p>
      <button type="button" className="btn-primary full" disabled={busy} onClick={add}>
        {busy ? 'Adding…' : t('profile.btn.add.wallet')}
      </button>
    </section>
  );
}
export default WalletsSection;
