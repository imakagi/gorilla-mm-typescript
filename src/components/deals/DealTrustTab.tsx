'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { apiCall } from '@/lib/api';
import { verifyCombinedFingerprint } from '@/lib/crypto/seeds';
import { fmtDateTime, type DealView } from './DealCard';

interface Trust {
  is_revealed?: boolean;
  revealed_at?: string | null;
  server_seed_hash?: string | null;
  server_seed?: string | null;
  client_seed_initiator?: string | null;
  client_seed_counter?: string | null;
  terms_hash?: string | null;
  combined_fingerprint?: string | null;
}
interface TrustRes {
  trust?: Trust;
  parties?: Array<{ username?: string | null; role?: string; key_fingerprint?: string | null }>;
  crypto?: Record<string, string>;
  canonical_doc?: string;
}

function Row({ label, value, mono }: { label: string; value?: ReactNode; mono?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 0', borderBottom: '1px solid var(--line)', alignItems: 'flex-start' }}>
      <span style={{ color: 'var(--ink-3)', fontSize: 13, flexShrink: 0 }}>{label}</span>
      <span style={{ color: 'var(--ink)', fontSize: 12.5, textAlign: 'right', wordBreak: 'break-all', fontFamily: mono ? 'ui-monospace,SFMono-Regular,Menlo,monospace' : undefined }}>
        {value || '—'}
      </span>
    </div>
  );
}

export function DealTrustTab({ deal, refreshKey }: { deal: DealView; refreshKey?: number }) {
  const [data, setData] = useState<TrustRes | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [advanced, setAdvanced] = useState(false);
  const [verifyResult, setVerifyResult] = useState<{ ok: boolean | null; text: string }>({ ok: null, text: '' });

  const load = useCallback(async () => {
    setLoading(true);
    const res = await apiCall<TrustRes>('deals', { action: 'get_trust', public_id: deal.public_id });
    setLoading(false);
    if (!res.success) { setError(res.error || 'Could not load trust info.'); return; }
    setError('');
    setData(res);
  }, [deal.public_id]);

  useEffect(() => { load(); }, [load, refreshKey]);

  if (loading && !data) {
    return (
      <div className="section">
        <div className="chat-loading-spinner" style={{ margin: '20px auto' }} />
        <p style={{ textAlign: 'center', color: 'var(--ink-3)' }}>Loading proofs…</p>
      </div>
    );
  }
  if (error && !data) return <div className="section"><p className="panel-error">{error}</p></div>;
  if (!data) return null;

  const trust = data.trust ?? {};
  const sealed = !trust.is_revealed;
  const meIsInitiator = deal.role_initiator === deal.i_am;
  const mySeed = meIsInitiator ? trust.client_seed_initiator : trust.client_seed_counter;
  const counterSeed = meIsInitiator ? trust.client_seed_counter : trust.client_seed_initiator;

  async function verify() {
    if (!trust.is_revealed) {
      setVerifyResult({ ok: null, text: 'Verification is available after the deal settles.' });
      return;
    }
    if (!trust.server_seed || !trust.client_seed_initiator || !trust.client_seed_counter || !trust.terms_hash || !trust.combined_fingerprint) {
      setVerifyResult({ ok: null, text: 'Some seeds are missing — cannot verify yet.' });
      return;
    }
    try {
      const ok = await verifyCombinedFingerprint(
        trust.server_seed, trust.client_seed_initiator, trust.client_seed_counter,
        trust.terms_hash, trust.combined_fingerprint,
      );
      setVerifyResult(ok
        ? { ok: true, text: `✓ Match. Fingerprint ${trust.combined_fingerprint.slice(0, 16)}… recomputed locally and matches the server.` }
        : { ok: false, text: '✗ Mismatch! Locally recomputed fingerprint does not match the server.' });
    } catch {
      setVerifyResult({ ok: false, text: 'Verification failed in this browser.' });
    }
  }

  return (
    <>
      <div className="section">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6, flexWrap: 'wrap' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, background: sealed ? 'var(--blue)' : 'var(--green, #2BBF6B)', color: '#fff', fontSize: 11, fontWeight: 700, letterSpacing: '0.02em', textTransform: 'uppercase' }}>
            {sealed ? <Lock size={11} /> : <Unlock size={11} />}
            {sealed ? 'Sealed (committed)' : 'Revealed'}
          </span>
          <span style={{ color: 'var(--ink-3)', fontSize: 12 }}>
            {sealed ? 'Server seed sealed until the deal settles.' : `Revealed at ${fmtDateTime(trust.revealed_at)}`}
          </span>
        </div>
        <h2 className="section-title">Cryptographic proofs</h2>
        <p style={{ color: 'var(--ink-3)', fontSize: 13.5, lineHeight: 1.55, marginBottom: 10 }}>
          Every Gorilla MM deal commits to a random server seed up front, then reveals it on settlement so anyone can verify the deal record was never tampered with after the fact.
        </p>
        <Row label="Server seed (committed)" value={trust.server_seed_hash} mono />
        {sealed
          ? <Row label="Server seed (sealed)" value="Will reveal at settlement" />
          : <Row label="Server seed (revealed)" value={trust.server_seed} mono />}
        <Row label="Your client seed" value={mySeed} mono />
        <Row label="Counterparty's client seed" value={counterSeed || '— (not yet submitted)'} mono />
        <Row label="Terms hash (SHA-256 of terms)" value={trust.terms_hash} mono />
        <Row label="Combined deal fingerprint"
          value={trust.combined_fingerprint || (sealed ? '— (computed at settlement)' : '—')} mono />
        <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {!sealed && trust.combined_fingerprint && (
            <button type="button" className="btn-outline" style={{ flex: 1, minWidth: 140 }} onClick={verify}>
              Verify in browser
            </button>
          )}
          <button type="button" className="btn-ghost" style={{ flex: 1, minWidth: 140 }}
            onClick={() => setAdvanced((v) => !v)}>
            {advanced ? 'Hide advanced' : 'Show advanced'}
          </button>
        </div>
        {verifyResult.text && (
          <p style={{ fontSize: 13, marginTop: 8, color: verifyResult.ok === true ? 'var(--green, #2BBF6B)' : verifyResult.ok === false ? 'var(--red, #FF4D4F)' : 'var(--ink-3)' }}>
            {verifyResult.text}
          </p>
        )}
      </div>

      {advanced && (
        <>
          <div className="section">
            <h2 className="section-title">Public-key fingerprints</h2>
            <p style={{ color: 'var(--ink-3)', fontSize: 13, lineHeight: 1.5, marginBottom: 8 }}>
              Each party&apos;s chat identity is bound to a public key. Compare these against what the other person sees on their device — if they don&apos;t match, you&apos;re talking to an impostor.
            </p>
            {(data.parties ?? []).length === 0
              ? <p style={{ color: 'var(--ink-3)' }}>No keys registered yet.</p>
              : (data.parties ?? []).map((p, i) => (
                <div key={i} style={{ padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ color: 'var(--ink)', fontWeight: 600 }}>@{p.username || '—'}</span>
                    <span style={{ color: 'var(--ink-3)', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{p.role}</span>
                  </div>
                  <div style={{ fontFamily: 'ui-monospace,SFMono-Regular,Menlo,monospace', fontSize: 12, color: 'var(--ink-2)', wordBreak: 'break-all', marginTop: 4 }}>
                    {p.key_fingerprint || '— (no chat keys registered yet)'}
                  </div>
                </div>
              ))}
          </div>
          <div className="section">
            <h2 className="section-title">Algorithms</h2>
            {Object.entries(data.crypto ?? {}).map(([k, v]) => (
              <Row key={k} label={k.replace(/_/g, ' ')} value={v} />
            ))}
          </div>
          <div className="section">
            <h2 className="section-title">Canonical deal document</h2>
            <p style={{ color: 'var(--ink-3)', fontSize: 13, lineHeight: 1.5, marginBottom: 8 }}>
              This is the exact bytes both parties signed. The terms hash above is SHA-256 of this string.
            </p>
            <pre style={{ fontFamily: 'ui-monospace,SFMono-Regular,Menlo,monospace', fontSize: 12, background: 'var(--card)', border: '1px solid var(--line)', borderRadius: 10, padding: 12, overflowX: 'auto', color: 'var(--ink-2)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
              {data.canonical_doc || ''}
            </pre>
          </div>
        </>
      )}
    </>
  );
}
export default DealTrustTab;
