'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ImagePlus, Info, Lock, LockKeyhole, Reply, Send, Settings, X } from 'lucide-react';
import { apiCall } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useModal } from '@/components/providers/ModalProvider';
import { useLiveDeals } from '@/components/providers/LiveDealsProvider';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedTick } from '@/components/common/VerifiedTick';
import {
  decryptMessage, encryptMessage, ensureSigningKey, requireSecureContext,
  signPlaintext, verifySignature,
} from '@/lib/crypto/e2e';
import { kdbClear } from '@/lib/crypto/keystore';
import { compressImage } from '@/lib/image';
import { playSound } from '@/lib/sound';
import { parseDate } from '@/components/deals/DealCard';

interface Peer {
  user_id: number; username?: string | null; nickname?: string | null;
  avatar?: string | null; verified?: boolean;
  public_key: string; signing_key: string; fingerprint?: string;
}
interface RawMsg {
  id: number; msg_group: string; sender_id: number; sender_nickname?: string;
  sender_fpr?: string; kind: string; ciphertext: string; signature?: string; created_at: string;
}
interface ReplyCtx { sender: string; text: string; msgGroup?: string }
interface Bubble {
  key: string; group?: string; mine?: boolean; system?: string;
  sender?: string; avatar?: string | null; verified?: boolean; verifiedSig?: boolean;
  kind?: string; text?: string; imageUrl?: string; created_at?: string; reply?: ReplyCtx | null;
}

const encMsg = encryptMessage as unknown as (
  plaintext: unknown, peerPublicKeyB64: string, kind: string, reply?: unknown,
) => Promise<unknown>;
const decMsg = decryptMessage as unknown as (envelopeJson: string, kind: string) => Promise<unknown>;
const signPt = signPlaintext as unknown as (plaintext: unknown) => Promise<string>;
const verifySig = verifySignature as unknown as (
  plaintext: unknown, sigB64: string, signingKeyB64: string,
) => Promise<boolean>;

function dataUrlToBuffer(dataUrl: string): ArrayBuffer {
  const b64 = dataUrl.split(',')[1] ?? '';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}
function fmtTime(s?: string): string {
  const d = parseDate(s);
  return d ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}
function rndId(len = 16): string {
  const b = new Uint8Array(len);
  crypto.getRandomValues(b);
  return Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
}
function normalizePlaintext(raw: unknown, kind: string): { text?: string; imageUrl?: string; reply?: ReplyCtx | null } {
  let value: unknown = raw;
  let reply: ReplyCtx | null = null;
  if (raw && typeof raw === 'object' && !(raw instanceof ArrayBuffer) && !ArrayBuffer.isView(raw)) {
    const obj = raw as Record<string, unknown>;
    reply = (obj.reply as ReplyCtx) ?? null;
    value = obj.plaintext ?? obj.content ?? obj.text ?? obj.data ?? '';
  }
  if (kind === 'image') {
    let buf: ArrayBuffer;
    if (value instanceof ArrayBuffer) buf = value;
    else if (ArrayBuffer.isView(value)) buf = (value as Uint8Array).buffer as ArrayBuffer;
    else if (typeof value === 'string' && value.startsWith('data:')) buf = dataUrlToBuffer(value);
    else if (typeof value === 'string') buf = dataUrlToBuffer('data:image/jpeg;base64,' + value);
    else buf = new ArrayBuffer(0);
    return { imageUrl: URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' })), reply };
  }
  if (typeof value === 'string') return { text: value, reply };
  if (value instanceof ArrayBuffer) return { text: new TextDecoder().decode(value), reply };
  if (ArrayBuffer.isView(value)) return { text: new TextDecoder().decode(value as Uint8Array), reply };
  return { text: '', reply };
}

export function ChatRoom({ dealId }: { dealId: string }) {
  const router = useRouter();
  const { user } = useAuth();
  const { t } = useI18n();
  const modal = useModal();
  const { deals: liveDeals } = useLiveDeals();
  const [secure, setSecure] = useState<boolean | null>(null);
  const [loadingText, setLoadingText] = useState('Setting up encryption…');
  const [ready, setReady] = useState(false);
  const [composerHidden, setComposerHidden] = useState(false);
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingImage, setPendingImage] = useState<{ buf: ArrayBuffer; url: string; name: string } | null>(null);
  const [replyTo, setReplyTo] = useState<ReplyCtx | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [counterparty, setCounterparty] = useState<string | null>(null);
  const [dealStatus, setDealStatus] = useState<string | null>(null);
  const [flashGroup, setFlashGroup] = useState<string | null>(null);

  const peersRef = useRef<Map<number, Peer>>(new Map());
  const selfIdRef = useRef<number | null>(null);
  const lastMsgIdRef = useRef(0);
  const seenGroupsRef = useRef<Set<string>>(new Set());
  const fingerprintRef = useRef('');
  const markTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const closedRef = useRef(false);
  const userRef = useRef(user);
  userRef.current = user;

  const api = useCallback((action: string, body: Record<string, unknown> = {}) =>
    apiCall<Record<string, unknown>>('room', { action, deal: dealId, ...body }), [dealId]);

  const pushBubble = useCallback((b: Bubble) => {
    setBubbles((prev) => [...prev, b]);
    requestAnimationFrame(() => {
      const el = messagesRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }, []);
  const systemLine = useCallback((text: string) => {
    pushBubble({ key: 'sys-' + rndId(6), system: text });
  }, [pushBubble]);

  const maybeMarkRead = useCallback(() => {
    if (markTimerRef.current) clearTimeout(markTimerRef.current);
    markTimerRef.current = setTimeout(() => {
      if (lastMsgIdRef.current > 0) {
        api('mark_read', { last_seen_id: lastMsgIdRef.current }).catch(() => { /* ignore */ });
      }
    }, 600);
  }, [api]);

  const loadPeers = useCallback(async () => {
    const data = await api('peers') as unknown as {
      success: boolean; error?: string; self_id?: number; deal_status?: string; peers?: Peer[];
    };
    if (!data.success) throw new Error(data.error || 'Could not load peers.');
    selfIdRef.current = data.self_id ?? selfIdRef.current;
    if (data.deal_status) setDealStatus(data.deal_status);
    const map = new Map<number, Peer>();
    let other: string | null = null;
    for (const p of data.peers ?? []) {
      map.set(Number(p.user_id), p);
      if (Number(p.user_id) !== Number(data.self_id)) {
        other = p.username || p.nickname || null;
        setCounterparty(other);
      }
    }
    peersRef.current = map;
    return { map, other };
  }, [api]);

  const decryptAndRender = useCallback(async (m: RawMsg) => {
    lastMsgIdRef.current = Math.max(lastMsgIdRef.current, Number(m.id));
    if (seenGroupsRef.current.has(m.msg_group)) return;
    seenGroupsRef.current.add(m.msg_group);
    let envelopeReply: ReplyCtx | null = null;
    try {
      const parsed = JSON.parse(m.ciphertext) as { reply?: ReplyCtx | null };
      envelopeReply = parsed.reply ?? null;
    } catch { /* envelope may be opaque to us */ }
    let plain: ReturnType<typeof normalizePlaintext>;
    try {
      plain = normalizePlaintext(await decMsg(m.ciphertext, m.kind), m.kind);
    } catch {
      return;
    }
    const mine = Number(m.sender_id) === Number(selfIdRef.current);
    const peer = peersRef.current.get(Number(m.sender_id));
    let verifiedSig = mine;
    if (!mine && peer && m.signature) {
      try {
        const pt: unknown = m.kind === 'image'
          ? (plain.imageUrl ? await (await fetch(plain.imageUrl)).arrayBuffer() : '')
          : (plain.text ?? '');
        verifiedSig = await verifySig(pt, m.signature, peer.signing_key);
        if (peer.fingerprint && m.sender_fpr && peer.fingerprint !== m.sender_fpr) verifiedSig = false;
      } catch { verifiedSig = false; }
    }
    pushBubble({
      key: m.msg_group, group: m.msg_group, mine,
      sender: mine ? (userRef.current?.username || 'you') : (peer?.username || peer?.nickname || m.sender_nickname || ''),
      avatar: mine ? userRef.current?.avatar : peer?.avatar,
      verified: mine ? !!userRef.current?.verified : !!peer?.verified,
      verifiedSig, kind: m.kind, text: plain.text, imageUrl: plain.imageUrl,
      created_at: m.created_at, reply: plain.reply ?? envelopeReply,
    });
  }, [pushBubble]);

  const poll = useCallback(async () => {
    const data = await api('poll', { since: lastMsgIdRef.current }) as unknown as {
      success: boolean; self_id?: number; messages?: RawMsg[];
    };
    if (!data.success) return;
    if (data.self_id) selfIdRef.current = data.self_id;
    let any = false;
    for (const m of data.messages ?? []) { await decryptAndRender(m); any = true; }
    if (any) {
      maybeMarkRead();
      if (!document.hidden) { try { playSound('received'); } catch { /* ignore */ } }
    }
  }, [api, decryptAndRender, maybeMarkRead]);

  const join = useCallback(async () => {
    setLoadingText('Setting up encryption…');
    setReady(false);
    try {
      const keys = await ensureSigningKey();
      fingerprintRef.current = keys.fingerprint;
      setLoadingText('Opening encrypted chat…');
      let other: string | null = null;
      try {
        other = (await loadPeers()).other;
      } catch (e) {
        setReady(true);
        setComposerHidden(true);
        systemLine(e instanceof Error ? e.message : 'Chat unavailable for this deal.');
        return;
      }
      setReady(true);
      setComposerHidden(false);
      const meName = userRef.current?.username || 'you';
      setBubbles([]);
      seenGroupsRef.current = new Set();
      lastMsgIdRef.current = 0;
      systemLine(`End-to-end encrypted · @${meName} ↔ @${other || 'counterparty'} · Messages auto-delete after 48h`);
      const data = await api('history') as unknown as {
        success: boolean; self_id?: number; messages?: RawMsg[];
      };
      if (data.success) {
        if (data.self_id) selfIdRef.current = data.self_id;
        if (data.messages && data.messages.length > 0) {
          systemLine(t('chat.system.earlier') === 'chat.system.earlier' ? '— Earlier messages —' : t('chat.system.earlier'));
          for (const m of data.messages) await decryptAndRender(m);
          maybeMarkRead();
        } else {
          systemLine('Encrypted chat for this deal. Say hi 👋');
        }
      }
      setTimeout(() => inputRef.current?.focus(), 200);
    } catch (e) {
      setReady(true);
      systemLine('Could not open chat: ' + (e instanceof Error ? e.message : String(e)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, loadPeers, decryptAndRender, maybeMarkRead, systemLine]);

  useEffect(() => {
    const ok = requireSecureContext();
    setSecure(ok);
    setCompact(localStorage.getItem('gm_chat_compact') === '1');
    setSoundOn(localStorage.getItem('gm_sound_muted') !== '1' && localStorage.getItem('gm_sound') !== '0');
    if (!ok || !user?.username) return;
    join();
    const id = setInterval(async () => {
      if (document.hidden) return;
      try { await loadPeers(); await poll(); } catch { /* transient */ }
    }, 4000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealId, user?.username]);

  useEffect(() => () => {
    bubbles.forEach((b) => { if (b.imageUrl?.startsWith('blob:')) URL.revokeObjectURL(b.imageUrl); });
    if (pendingImage) URL.revokeObjectURL(pendingImage.url);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.activeElement === inputRef.current) return;
      if (settingsOpen) { setSettingsOpen(false); return; }
      router.push('/chat');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [settingsOpen, router]);

  useEffect(() => {
    const list = (liveDeals ?? []) as Array<{ public_id?: string; status?: string }>;
    const d = Array.isArray(list) ? list.find((x) => x.public_id === dealId) : undefined;
    if (!d?.status) return;
    setDealStatus(d.status);
    const open = ['accepted', 'funded', 'delivered', 'completed', 'disputed', 'resolved'].includes(d.status);
    if (!open && !closedRef.current) {
      closedRef.current = true;
      setComposerHidden(true);
      systemLine(`Deal status changed to "${d.status}" — chat closed.`);
    }
  }, [liveDeals, dealId, systemLine]);

  async function sendMessage(kind: 'text' | 'image', plaintext: unknown, display: { text?: string; imageUrl?: string }) {
    await loadPeers();
    if (peersRef.current.size === 0) { systemLine('Counterparty has not set up keys yet.'); return; }
    const signature = await signPt(plaintext);
    const msgGroup = rndId(16);
    const envelope = [];
    for (const [uid, peer] of peersRef.current) {
      const ciphertext = await encMsg(plaintext, peer.public_key, kind, replyTo);
      envelope.push({
        recipient_id: uid,
        ciphertext: typeof ciphertext === 'string' ? ciphertext : JSON.stringify(ciphertext),
        signature,
      });
    }
    const res = await api('send', { kind, msg_group: msgGroup, envelope });
    if (!res.success) { systemLine(`Send failed: ${res.error || 'unknown'}`); return; }
    seenGroupsRef.current.add(msgGroup);
    try { playSound('sent'); } catch { /* ignore */ }
    pushBubble({
      key: msgGroup, group: msgGroup, mine: true,
      sender: user?.username || 'you', avatar: user?.avatar, verified: !!user?.verified,
      verifiedSig: true, kind, text: display.text, imageUrl: display.imageUrl,
      created_at: new Date().toISOString(), reply: replyTo,
    });
  }

  async function send() {
    const text = input.trim();
    if (!text && !pendingImage) return;
    setSending(true);
    try {
      if (pendingImage) {
        await sendMessage('image', pendingImage.buf, { imageUrl: pendingImage.url });
        setPendingImage(null);
      }
      if (text) await sendMessage('text', text, { text });
      setInput('');
      setReplyTo(null);
      if (inputRef.current) inputRef.current.style.height = 'auto';
    } catch (e) {
      systemLine('Send failed: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSending(false);
    }
  }

  async function resetKeys() {
    const ok = await modal.confirm({
      title: 'Reset chat keys?',
      body: 'Existing messages will be removed from the server and you will get a fresh fingerprint.',
      ok: 'Reset', cancel: 'Keep',
    });
    if (!ok) return;
    try {
      await apiCall('room', { action: 'reset_key' });
      await (kdbClear as unknown as () => Promise<unknown>)();
    } catch { /* continue to rejoin */ }
    setReplyTo(null);
    closedRef.current = false;
    await join();
  }

  function showInfo() {
    modal.alert({
      title: 'Deal Chat Info',
      body: `Deal: ${dealId}\nYou: @${user?.username || '—'}${user?.verified ? ' ✓' : ''}\n`
        + `With: @${counterparty || '—'}\nStatus: ${dealStatus || '—'}\n`
        + `Your fingerprint: ${fingerprintRef.current || '(no key yet)'}\n\n`
        + 'Messages are end-to-end encrypted (RSA-OAEP + AES-GCM). The server never sees plaintext. Messages auto-delete after 48h.',
      ok: 'Got it',
    });
  }

  if (secure === false || (user && !user.username)) {
    const noUsername = secure !== false;
    return (
      <div className="chat-page">
        <div className="chat-blocked">
          <div className="chat-blocked-icon"><LockKeyhole size={40} aria-hidden /></div>
          <h3>{noUsername ? 'Set a username first' : 'Encrypted chat needs HTTPS'}</h3>
          <p>{noUsername
            ? 'Pick a username on the profile page so people can identify you in chat.'
            : <>Open this page over <b>https://</b> for end-to-end encryption to work.</>}</p>
          <Link href={noUsername ? '/profile' : '/dashboard'} className="btn-ghost full" style={{ marginTop: 18 }}>
            {noUsername ? 'Open profile' : 'Back to deals'}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="chat-page">
      <header className="chat-topbar">
        <Link href="/dashboard" className="chat-back-btn" title="Back" aria-label="Back">
          <ChevronLeft size={20} strokeWidth={2.4} />
        </Link>
        <div className="chat-title-block">
          <div className="chat-title">
            <span className="chat-lock-icon"><Lock size={11} strokeWidth={2.5} /></span>
            <span>{counterparty ? '@' + counterparty : 'Deal Chat'}</span>
          </div>
          <span className="chat-peer-count">{dealStatus ? 'deal: ' + dealStatus : 'private · 1-on-1'}</span>
        </div>
        <div className="chat-topbar-actions">
          <button type="button" className="chat-icon-btn" title="Info" onClick={showInfo}><Info size={16} /></button>
          <button type="button" className="chat-icon-btn" title="Settings"
            onClick={() => setSettingsOpen((v) => !v)}><Settings size={16} /></button>
          <Link href="/dashboard" className="chat-close-btn" title="Close" aria-label="Close"><X size={18} /></Link>
        </div>
      </header>

      <div className={`chat-settings-panel${settingsOpen ? ' open' : ''}`}>
        <div className="csp-header">
          <span>Chat Settings</span>
          <button type="button" className="chat-icon-btn" onClick={() => setSettingsOpen(false)}><X size={16} /></button>
        </div>
        <div className="csp-body">
          <div className="csp-row">
            <span>Compact view</span>
            <label className="csp-toggle">
              <input type="checkbox" checked={compact} onChange={(e) => {
                setCompact(e.target.checked);
                localStorage.setItem('gm_chat_compact', e.target.checked ? '1' : '0');
              }} />
              <span className="csp-slider" />
            </label>
          </div>
          <div className="csp-row">
            <span>Sound notifications</span>
            <label className="csp-toggle">
              <input type="checkbox" checked={soundOn} onChange={(e) => {
                setSoundOn(e.target.checked);
                localStorage.setItem('gm_sound_muted', e.target.checked ? '0' : '1');
                localStorage.setItem('gm_sound', e.target.checked ? '1' : '0');
              }} />
              <span className="csp-slider" />
            </label>
          </div>
          <div className="csp-divider" />
          <button type="button" className="btn-ghost full" style={{ marginTop: 8 }} onClick={resetKeys}>
            Reset my keys
          </button>
        </div>
      </div>

      {!ready ? (
        <div className="chat-loading">
          <div className="chat-loading-spinner" />
          <p>{loadingText}</p>
        </div>
      ) : (
        <>
          <div ref={messagesRef} className={`chat-messages${compact ? ' compact' : ''}`} style={{ display: 'flex' }}>
            {bubbles.map((b) => b.system ? (
              <div key={b.key} className="chat-system-line">{b.system}</div>
            ) : (
              <div key={b.key} data-group={b.group}
                className={`chat-bubble-row${b.mine ? ' mine' : ''}${flashGroup === b.group ? ' flash' : ''}`}>
                <div className="chat-avatar">
                  <UserAvatar user={{ username: b.sender, avatar: b.avatar }} size={32} />
                </div>
                <div className="chat-bubble">
                  {!b.mine && (
                    <div className="chat-bubble-sender">
                      <span className="cb-name">@{b.sender}</span>
                      {b.verified && <VerifiedTick size={13} />}
                    </div>
                  )}
                  {b.reply?.sender && b.reply?.text && (
                    <div className="chat-reply-quote"
                      style={{ cursor: b.reply.msgGroup ? 'pointer' : undefined }}
                      onClick={() => {
                        const target = messagesRef.current?.querySelector(`[data-group="${b.reply?.msgGroup}"]`);
                        if (target) {
                          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          setFlashGroup(b.reply?.msgGroup ?? null);
                          setTimeout(() => setFlashGroup(null), 1000);
                        }
                      }}>
                      <span className="rq-sender">@{b.reply.sender}</span>
                      <span className="rq-text">{b.reply.text.slice(0, 80)}{b.reply.text.length > 80 ? '...' : ''}</span>
                    </div>
                  )}
                  {b.kind === 'image' && b.imageUrl ? (
                    <img className="chat-img" src={b.imageUrl} alt=""
                      onClick={() => window.open(b.imageUrl, '_blank')} />
                  ) : (
                    <div className="chat-bubble-text" style={{ whiteSpace: 'pre-wrap' }}>{b.text}</div>
                  )}
                  <div className="chat-bubble-meta">
                    {b.verifiedSig
                      ? <span className="verified" title="Signature verified">✓</span>
                      : (!b.mine && <span className="unverified" title="Unverified signature">!</span>)}
                    <span className="bubble-time">{fmtTime(b.created_at)}</span>
                    {b.kind === 'text' && b.text && (
                      <button type="button" className="bubble-reply-btn" title="Reply"
                        onClick={() => {
                          setReplyTo({ sender: b.mine ? (user?.username || '') : (b.sender || ''), text: b.text || '', msgGroup: b.group });
                          inputRef.current?.focus();
                        }}>
                        <Reply size={12} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {!composerHidden && (
            <div className="chat-composer" style={{ display: 'flex' }}>
              {replyTo && (
                <div className="chat-reply-bar" style={{ display: 'flex' }}>
                  <div className="reply-bar-line" />
                  <span className="reply-bar-text">
                    @{replyTo.sender}: {replyTo.text.slice(0, 60)}{replyTo.text.length > 60 ? '...' : ''}
                  </span>
                  <button type="button" className="reply-bar-cancel" onClick={() => setReplyTo(null)}>
                    <X size={14} />
                  </button>
                </div>
              )}
              {pendingImage && (
                <div className="chat-attach-preview" style={{ display: 'flex' }}>
                  <img src={pendingImage.url} alt="" />
                  <span>{pendingImage.name}</span>
                  <button type="button" aria-label="Remove attachment"
                    onClick={() => { URL.revokeObjectURL(pendingImage.url); setPendingImage(null); }}>
                    <X size={14} />
                  </button>
                </div>
              )}
              <div className="chat-input-row">
                <button type="button" className="chat-icon-btn" title="Attach image"
                  onClick={() => fileRef.current?.click()}>
                  <ImagePlus size={18} />
                </button>
                <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    if (!f.type.startsWith('image/')) { systemLine('Only images can be attached.'); return; }
                    try {
                      const dataUrl = await compressImage(f, 1280, 0.82);
                      const buf = dataUrlToBuffer(dataUrl);
                      setPendingImage({
                        buf, url: URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' })),
                        name: `${f.name} (${(buf.byteLength / 1024).toFixed(0)} KB)`,
                      });
                    } catch { systemLine('Could not process image.'); }
                  }} />
                <textarea ref={inputRef} className="chat-composer-input" rows={1} value={input}
                  placeholder={t('chat.message.placeholder') === 'chat.message.placeholder' ? 'Message...' : t('chat.message.placeholder')}
                  onChange={(e) => {
                    setInput(e.target.value);
                    e.target.style.height = 'auto';
                    e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
                    if (e.key === 'Escape') setReplyTo(null);
                  }} />
                <button type="button" className="chat-icon-btn chat-send-btn" title="Send"
                  disabled={sending} onClick={send}>
                  <Send size={18} />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
export default ChatRoom;
