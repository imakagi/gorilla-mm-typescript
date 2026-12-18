'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowRight, Check, ChevronLeft, ImagePlus, LayoutList, Link2, MessageCircle, ShieldCheck } from 'lucide-react';
import { apiCall, getToken } from '@/lib/api';
import { chainById } from '@/shared/chains';
import type { DealEvent, UserCard } from '@/shared/types';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { useModal } from '@/components/providers/ModalProvider';
import { useLiveDeals } from '@/components/providers/LiveDealsProvider';
import { AppChrome } from '@/components/chrome/AppChrome';
import { TokenIcon } from '@/components/common/TokenIcon';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedTick } from '@/components/common/VerifiedTick';
import { signDealTerms } from '@/lib/crypto/e2e';
import { compressImage } from '@/lib/image';
import {
  fmtAmount, fmtDateTime, parseDate,
  type DealListing, type DealView, type EvidenceItem,
} from './DealCard';
import { DealPayBlock } from './DealPayBlock';
import { DealListingTab } from './DealListingTab';
import { DealTrustTab } from './DealTrustTab';
import { DisputeModal } from './DisputeModal';

interface GetRes {
  deal?: DealView; canonical_doc?: string; events?: DealEvent[]; evidence?: EvidenceItem[];
}

function formatRemaining(ms: number): string {
  if (ms <= 0) return '0s';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

function Party({ party, roleLabel }: { party?: UserCard; roleLabel: string }) {
  return (
    <div className="deal-party">
      <div className="deal-party-avatar">
        <UserAvatar user={party ?? null} size={56} />
        <div className={`deal-party-sig${party?.signed ? '' : ' unsigned'}`}
          title={party?.signed ? 'Signed' : 'Not signed yet'}>
          {party?.signed ? <Check size={11} strokeWidth={3} /> : '·'}
        </div>
      </div>
      <div className="deal-party-name">
        @{party?.username || '—'} {party?.verified && <VerifiedTick size={12} />}
      </div>
      <div className="deal-party-role">{roleLabel}</div>
    </div>
  );
}

const EVENT_LABELS: Record<string, string> = {
  created: 'Deal created', signed: 'Terms signed', accepted: 'Deal accepted',
  chat_unlocked: 'Chat unlocked between parties', cancelled: 'Deal cancelled',
  funded: 'Payment reported', tx_verified: 'Payment verified on-chain',
  delivered: 'Marked delivered', completed: 'Buyer confirmed receipt — completed',
  disputed: 'Dispute opened', evidence_added: 'Evidence submitted', resolved: 'Dispute resolved',
};

export function DealDetail({ publicId }: { publicId: string }) {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();
  const { toast } = useNotify();
  const modal = useModal();
  const { version, lastEvent } = useLiveDeals();
  const [deal, setDeal] = useState<DealView | null>(null);
  const [canonicalDoc, setCanonicalDoc] = useState('');
  const [events, setEvents] = useState<DealEvent[]>([]);
  const [evidence, setEvidence] = useState<EvidenceItem[]>([]);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'overview' | 'listing' | 'trust'>('overview');
  const [txHash, setTxHash] = useState('');
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [evidenceText, setEvidenceText] = useState('');
  const [evidenceKind, setEvidenceKind] = useState<'text' | 'image' | 'url'>('text');
  const [evidenceImage, setEvidenceImage] = useState('');
  const [trustKey, setTrustKey] = useState(0);
  const evidenceFileRef = useRef<HTMLInputElement>(null);
  const dealRef = useRef<DealView | null>(null);
  dealRef.current = deal;

  useEffect(() => {
    if (!publicId) router.replace('/dashboard');
    else if (!authLoading && !user && !getToken()) router.replace('/login');
  }, [publicId, user, authLoading, router]);

  const load = useCallback(async () => {
    if (!publicId) return;
    const res = await apiCall<GetRes>('deals', { action: 'get', public_id: publicId });
    if (!res.success || !res.deal) { setError(res.error || "Couldn't load this deal."); return; }
    setError('');
    setDeal(res.deal);
    setCanonicalDoc(res.canonical_doc ?? '');
    setEvents(res.events ?? []);
    setEvidence(res.evidence ?? []);
  }, [publicId]);

  useEffect(() => { if (user) load(); }, [user, load]);
  useEffect(() => {
    if (!user || version === 0) return;
    const ev = lastEvent as { deal_public?: string; public_id?: string } | null;
    if (!ev || ev.deal_public === publicId || ev.public_id === publicId) {
      load().then(() => setTrustKey((k) => k + 1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden) load().then(() => setTrustKey((k) => k + 1));
    }, 60000);
    return () => clearInterval(id);
  }, [load]);

  const cancelAt = parseDate(deal?.cancel_available_at)?.getTime() ?? 0;
  const disputeUntil = parseDate(deal?.dispute_available_until)?.getTime() ?? 0;
  const now = useNow(!!deal && ((cancelAt > Date.now()) || (deal.status === 'completed' && disputeUntil > Date.now())));

  if (!deal) {
    return (
      <AppChrome active="deals">
        {error ? (
          <div className="deals-empty">
            <div className="deals-empty-icon"><AlertTriangle size={36} aria-hidden /></div>
            <p>{error}</p>
            <Link href="/dashboard" className="btn-outline">{t('deal.error.back')}</Link>
          </div>
        ) : (
          <div className="deals-empty">
            <div className="chat-loading-spinner" style={{ margin: '0 auto 14px' }} />
            <p>{t('deal.loading')}</p>
          </div>
        )}
      </AppChrome>
    );
  }

  const d = deal;
  const myUnsigned = d.i_am === 'buyer' ? !d.buyer?.signed : !d.seller?.signed;
  const chainMeta = chainById(d.chain);

  async function act(action: string, okMsg: string, extra?: Record<string, unknown>) {
    const res = await apiCall<{ code?: string; seconds_remaining?: number }>('deals', {
      action, public_id: publicId, ...extra,
    });
    if (!res.success) {
      if (res.code === 'cancel_cooloff' && res.seconds_remaining) {
        toast('Cancel locked · ' + formatRemaining(res.seconds_remaining * 1000), 'err');
        await load();
        return false;
      }
      toast(res.error || 'Action failed.', 'err');
      return false;
    }
    toast(okMsg, 'ok');
    await load();
    return true;
  }

  async function signMine() {
    try {
      await signDealTerms(publicId, canonicalDoc);
      toast('Signed', 'ok');
      await load();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Signing failed.', 'err');
    }
  }

  async function acceptDeal() {
    const res = await apiCall<{ canonical_doc?: string; need_sign?: boolean }>('deals', {
      action: 'accept', public_id: publicId,
    });
    if (!res.success) {
      if (res.canonical_doc && res.need_sign) {
        try {
          await signDealTerms(publicId, res.canonical_doc);
          const r2 = await apiCall('deals', { action: 'accept', public_id: publicId });
          if (!r2.success) { toast(r2.error || 'Could not accept.', 'err'); return; }
          toast('Deal accepted', 'ok');
          await load();
        } catch (e) {
          toast(e instanceof Error ? e.message : 'Could not sign.', 'err');
        }
        return;
      }
      toast(res.error || 'Could not accept.', 'err');
      return;
    }
    toast('Deal accepted', 'ok');
    await load();
  }

  async function confirmAct(title: string, body: string, ok: string, action: string, okMsg: string) {
    if (!await modal.confirm({ title, body, ok })) return;
    await act(action, okMsg);
  }

  async function recheckTx(silent = false) {
    const res = await apiCall<{ deal?: DealView }>('deals', { action: 'recheck_tx', public_id: publicId });
    if (!res.success) {
      if (!silent) toast(res.error || 'Could not recheck.', 'err');
      return;
    }
    if (!silent) toast(res.deal?.tx_verified ? 'Verified ✓' : 'Still verifying…', res.deal?.tx_verified ? 'ok' : undefined);
    await load();
  }

  async function submitTx() {
    const tx = txHash.replace(/\s+/g, '');
    if (!tx) { toast('Paste your transaction hash.', 'err'); return; }
    const ok = await act('submit_tx', 'Tx submitted — verifying…', { tx_hash: tx });
    if (ok) {
      setTimeout(() => {
        if (dealRef.current && !dealRef.current.tx_verified) recheckTx(true);
      }, 8000);
    }
  }

  async function addEvidence() {
    const body = evidenceKind === 'image' ? evidenceImage : evidenceText.trim();
    if (evidenceKind === 'url' && !/^https?:\/\//i.test(body)) {
      toast('Paste a valid http(s) URL.', 'err');
      return;
    }
    if (!body) { toast(evidenceKind === 'image' ? 'Attach an image first.' : 'Write something first.', 'err'); return; }
    const ok = await act('add_evidence', 'Evidence added', { body, kind: evidenceKind });
    if (ok) { setEvidenceText(''); setEvidenceImage(''); setEvidenceKind('text'); }
  }

  const banner = ((): { cls: string; html: ReactNode } => {
    switch (d.status) {
      case 'proposed':
        return { cls: '', html: d.i_am === d.role_initiator
          ? (!d.buyer?.signed && !d.seller?.signed
            ? <><b>Sign the terms</b> — your signature is required to send this proposal.</>
            : <><b>Waiting for the other party to accept.</b> They&apos;ve been notified.</>)
          : <><b>Review and accept this deal</b> — sign the terms, then accept.</> };
      case 'accepted':
        return { cls: 'warn', html: d.i_am === 'buyer'
          ? <><b>Pay the seller now</b>, then paste the transaction hash below to lock the deal.</>
          : <><b>Waiting for buyer to fund.</b> They&apos;ve been notified.</> };
      case 'funded':
        if (!d.tx_verified) return { cls: 'warn', html: <>Payment reported. <b>Verifying on-chain…</b> This usually takes a minute.</> };
        return { cls: 'success', html: d.i_am === 'seller'
          ? <><b>Payment confirmed on-chain.</b> Deliver, then mark delivered.</>
          : <><b>Payment confirmed.</b> Waiting for seller to deliver.</> };
      case 'delivered':
        return { cls: '', html: d.i_am === 'buyer'
          ? <><b>Seller marked the deal delivered.</b> Confirm receipt to complete, or open a dispute if something&apos;s wrong.</>
          : <><b>Waiting for buyer to confirm receipt.</b> They&apos;ve been notified.</> };
      case 'completed':
        return { cls: 'success', html: <>🎉 <b>Deal completed.</b> Notarized handshake sealed.</> };
      case 'cancelled':
        return { cls: '', html: <>Deal cancelled before funding. No on-chain action took place.</> };
      case 'disputed':
        return { cls: 'danger', html: <><b>Dispute open.</b> Both parties: add evidence below. An arbiter will review.</> };
      case 'resolved':
        return { cls: 'success', html: <><b>Dispute resolved.</b> Decision: {d.arbiter_decision || '—'}.</> };
      default:
        return { cls: '', html: null };
    }
  })();

  const cancelLocked = cancelAt > 0 && cancelAt - now > 0;
  const cancelButton = (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6, flex: 1 }}>
      <button type="button" className="btn-ghost" disabled={cancelLocked}
        title={cancelLocked ? 'Cancel unlocks 24 hours after the deal was created.' : undefined}
        onClick={() => confirmAct('Cancel this deal?', 'This cannot be undone.', 'Cancel deal', 'cancel', 'Deal cancelled')}>
        {cancelLocked
          ? t('deal.cancel.locked', { time: formatRemaining(cancelAt - now) })
          : t('deal.action.cancel')}
      </button>
      {cancelLocked && (
        <p className="cancel-locked-hint" style={{ margin: 0, color: 'var(--ink-3)', fontSize: 12, lineHeight: 1.45 }}>
          {t('deal.cancel.locked.hint')}
        </p>
      )}
    </div>
  );

  const disputeRemaining = disputeUntil - now;
  const disputeButton = (d.status !== 'completed' || disputeRemaining > 0) ? (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6, flex: 1 }}>
      <button type="button" className="btn-danger" onClick={() => setDisputeOpen(true)}>
        {t('deal.action.dispute')}
        {d.status === 'completed' && disputeUntil > 0 && (
          <> · {t('deal.dispute.window.closes', { time: formatRemaining(disputeRemaining) })}</>
        )}
      </button>
      {d.status === 'completed' && disputeUntil > 0 && (
        <p className="dispute-window-hint" style={{ margin: 0, color: 'var(--ink-3)', fontSize: 12, lineHeight: 1.45 }}>
          {t('deal.dispute.window.hint')}
        </p>
      )}
    </div>
  ) : null;

  const actions: ReactNode[] = [];
  if (d.status === 'proposed') {
    if (myUnsigned) actions.push(<button key="sign" type="button" className="btn-primary" onClick={signMine}>{t('deal.action.sign')}</button>);
    else if (d.i_am !== d.role_initiator) actions.push(<button key="accept" type="button" className="btn-success" onClick={acceptDeal}>{t('deal.action.accept')}</button>);
    else actions.push(<button key="await" type="button" className="btn-outline" disabled>Awaiting acceptance…</button>);
    if (d.i_am === d.role_initiator) {
      actions.push(<button key="cancel" type="button" className="btn-ghost"
        onClick={() => confirmAct('Cancel this deal?', 'This cannot be undone.', 'Cancel deal', 'cancel', 'Deal cancelled')}>{t('deal.action.cancel')}</button>);
    }
  } else if (d.status === 'accepted') {
    if (d.i_am === 'buyer') actions.push(<button key="pay" type="button" className="btn-primary" onClick={submitTx}>I&apos;ve paid — submit tx hash</button>);
    actions.push(<span key="cancel" style={{ display: 'contents' }}>{cancelButton}</span>);
  } else if (d.status === 'funded') {
    if (!d.tx_verified) actions.push(<button key="recheck" type="button" className="btn-outline" onClick={() => recheckTx()}>{t('deal.action.recheck')}</button>);
    if (d.i_am === 'seller' && d.tx_verified) {
      actions.push(<button key="deliver" type="button" className="btn-success"
        onClick={() => confirmAct('Mark delivered?', 'The buyer will be asked to confirm receipt.', 'Mark delivered', 'mark_delivered', 'Marked delivered')}>{t('deal.action.delivered')}</button>);
    }
    actions.push(<span key="dispute" style={{ display: 'contents' }}>{disputeButton}</span>);
  } else if (d.status === 'delivered') {
    if (d.i_am === 'buyer') {
      actions.push(<button key="confirm" type="button" className="btn-success"
        onClick={() => confirmAct('Confirm receipt?', 'This finalizes the deal — seller sees ✓ completed.', 'Confirm & release', 'confirm_received', 'Deal completed 🎉')}>{t('deal.action.received')}</button>);
    }
    actions.push(<span key="dispute" style={{ display: 'contents' }}>{disputeButton}</span>);
  } else if (d.status === 'completed' && d.dispute_available_until && disputeButton) {
    actions.push(<span key="dispute" style={{ display: 'contents' }}>{disputeButton}</span>);
  }
  if (['accepted', 'funded', 'delivered', 'completed', 'disputed', 'resolved'].includes(d.status)) {
    actions.push(
      <Link key="chat" href={`/chat?deal=${encodeURIComponent(d.public_id)}`} className="btn-outline"
        style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <MessageCircle size={15} /> Open chat
      </Link>,
    );
  }

  const tabBtn = (key: typeof tab, label: ReactNode) => (
    <button type="button" role="tab" aria-selected={tab === key} className="trust-tab-btn"
      onClick={() => setTab(key)}
      style={{
        background: 'transparent', border: 'none', padding: '11px 14px', fontWeight: 600,
        fontSize: 14, cursor: 'pointer', color: tab === key ? 'var(--ink)' : 'var(--ink-3)',
        borderBottom: `2px solid ${tab === key ? 'var(--blue)' : 'transparent'}`, marginBottom: -1,
      }}>
      {label}
    </button>
  );

  return (
    <AppChrome active="deals">
      <div className="deal-detail-header">
        <Link href="/dashboard" className="deal-back" title={t('deal.back')} aria-label={t('deal.back')}>
          <ChevronLeft size={18} strokeWidth={2.4} />
        </Link>
        <div className="deal-detail-title">
          <h1>
            <span>{t('deal.heading')}</span>{' '}
            <span className={`status-pill status-${d.status}`}>{d.status}</span>
          </h1>
          <div className="deal-id">{d.public_id}</div>
        </div>
      </div>

      <div className="deal-headline">
        <div className="deal-headline-amount">
          <span className="deal-headline-coin" style={{ display: 'inline-flex', alignItems: 'center', marginRight: 10, verticalAlign: 'middle' }}>
            <TokenIcon chain={d.chain} size={28} />
          </span>
          <span>{fmtAmount(d.amount)}</span>
          <span className="deal-asset"> {d.asset_symbol}</span>
        </div>
        <div className="deal-headline-chain">{chainMeta?.label ?? d.chain}</div>
      </div>

      <div className="deal-parties">
        <Party party={d.buyer} roleLabel={t('deal.party.buyer')} />
        <div className="deal-arrow"><ArrowRight size={22} /></div>
        <Party party={d.seller} roleLabel={t('deal.party.seller')} />
      </div>

      <div role="tablist" style={{ display: 'flex', gap: 4, margin: '8px 0 14px', borderBottom: '1px solid var(--line)', padding: '0 2px' }}>
        {tabBtn('overview', t('deal.tab.overview'))}
        {tabBtn('listing', <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><LayoutList size={14} /> {t('deal.tab.listing')}</span>)}
        {tabBtn('trust', <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><ShieldCheck size={14} /> {t('deal.tab.trust')}</span>)}
      </div>

      {tab === 'listing' && (
        <DealListingTab deal={d} onListingChange={(l: DealListing) => setDeal({ ...d, listing: l })} />
      )}
      {tab === 'trust' && <DealTrustTab deal={d} refreshKey={trustKey} />}

      {tab === 'overview' && (
        <>
          <div className="section">
            <h2 className="section-title">{t('deal.section.terms')}</h2>
            <div style={{ fontSize: 14, color: 'var(--ink-2)', whiteSpace: 'pre-wrap', wordBreak: 'break-word', marginBottom: 14 }}>
              {d.description}
            </div>
            <div className="deal-meta-grid" style={{ margin: 0, padding: 0, background: 'transparent', border: 'none' }}>
              <div className="deal-meta-cell">
                <div className="deal-meta-label">{t('deal.meta.payto')}</div>
                <div className="deal-meta-value mono">{d.seller_address || '—'}</div>
              </div>
              <div className="deal-meta-cell">
                <div className="deal-meta-label">{t('deal.meta.created')}</div>
                <div className="deal-meta-value">{fmtDateTime(d.created_at)}</div>
              </div>
              {d.deadline_at && (
                <div className="deal-meta-cell">
                  <div className="deal-meta-label">{t('deal.meta.deadline')}</div>
                  <div className="deal-meta-value">{fmtDateTime(d.deadline_at)}</div>
                </div>
              )}
              {d.tx_hash && (
                <div className="deal-meta-cell">
                  <div className="deal-meta-label">{t('deal.meta.tx')}</div>
                  <div className="deal-meta-value mono">
                    <a href={(chainMeta?.explorerTx ?? '#') + d.tx_hash} target="_blank" rel="noopener">
                      {d.tx_hash.length > 16 ? `${d.tx_hash.slice(0, 8)}…${d.tx_hash.slice(-6)}` : d.tx_hash}
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className={`deal-state-banner${banner.cls ? ' ' + banner.cls : ''}`}>{banner.html}</div>

          {d.status === 'accepted' && d.i_am === 'buyer' && (
            <DealPayBlock deal={d} txHash={txHash} onTxChange={setTxHash} />
          )}

          <div className="deal-actions">{actions}</div>

          {(d.status === 'disputed' || d.status === 'resolved') && (
            <div className="section">
              <h2 className="section-title">{t('deal.section.evidence')}</h2>
              <div>
                {evidence.length === 0
                  ? <p style={{ fontSize: 12, color: 'var(--ink-4)' }}>No evidence submitted yet.</p>
                  : evidence.map((e) => (
                    <div key={e.id} className="evidence-item">
                      <div className="evidence-meta">
                        <b>@{e.username || '—'}</b>
                        <span>· {fmtDateTime(e.created_at)}</span>
                        {e.kind && e.kind !== 'text' && <span>· {e.kind}</span>}
                      </div>
                      <div className="evidence-body">
                        {e.kind === 'image' || e.body.startsWith('data:image/')
                          ? (
                            <a href={e.body} target="_blank" rel="noopener">
                              <img src={e.body} alt="Evidence" loading="lazy"
                                style={{ maxWidth: 260, width: '100%', borderRadius: 10, display: 'block' }} />
                            </a>
                          )
                          : e.kind === 'url' || /^https?:\/\//i.test(e.body)
                            ? <a href={e.body} target="_blank" rel="noopener noreferrer">{e.body}</a>
                            : e.body}
                      </div>
                    </div>
                  ))}
              </div>
              {d.status === 'disputed' && (
                <div className="field-group" style={{ marginTop: 12, marginBottom: 0 }}>
                  <label className="field-lbl">{t('deal.evidence.add')}</label>
                  <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                    {(['text', 'image', 'url'] as const).map((k) => (
                      <button key={k} type="button"
                        className={evidenceKind === k ? 'btn-primary' : 'btn-outline'}
                        style={{ padding: '6px 12px', fontSize: 13, textTransform: 'capitalize' }}
                        onClick={() => setEvidenceKind(k)}>
                        {k === 'image' ? <><ImagePlus size={13} /> Image</> : k === 'url' ? <><Link2 size={13} /> URL</> : 'Text'}
                      </button>
                    ))}
                  </div>
                  {evidenceKind === 'image' ? (
                    <>
                      <input ref={evidenceFileRef} type="file" accept="image/*" style={{ display: 'none' }}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (!f) return;
                          try { setEvidenceImage(await compressImage(f, 1280, 0.82)); }
                          catch { toast('Could not process image.', 'err'); }
                        }} />
                      <button type="button" className="btn-outline full" onClick={() => evidenceFileRef.current?.click()}>
                        {evidenceImage ? 'Replace image' : '+ Attach image'}
                      </button>
                      {evidenceImage && (
                        <img src={evidenceImage} alt="Evidence preview"
                          style={{ maxWidth: 220, width: '100%', borderRadius: 10, marginTop: 8, display: 'block' }} />
                      )}
                    </>
                  ) : (
                    <textarea className="raw-input" value={evidenceText} maxLength={4000}
                      onChange={(e) => setEvidenceText(e.target.value)}
                      placeholder={evidenceKind === 'url' ? 'https://…' : t('deal.evidence.ph')} />
                  )}
                  <button type="button" className="btn-outline full" style={{ marginTop: 8 }} onClick={addEvidence}>
                    {t('deal.evidence.submit')}
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="section">
            <h2 className="section-title">{t('deal.section.timeline')}</h2>
            <div className="deal-timeline">
              {events.length === 0
                ? <p style={{ fontSize: 12, color: 'var(--ink-4)' }}>No events yet.</p>
                : events.map((e, i) => (
                  <div key={e.id ?? i} className="timeline-item">
                    <div className="timeline-dot done" />
                    <div className="timeline-content">
                      <div className="timeline-title">{EVENT_LABELS[e.event_kind] ?? e.event_kind}</div>
                      <div className="timeline-time">{fmtDateTime(e.created_at)}</div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </>
      )}

      <DisputeModal open={disputeOpen} publicId={publicId}
        onClose={() => setDisputeOpen(false)} onDone={load} />
    </AppChrome>
  );
}
export default DealDetail;
