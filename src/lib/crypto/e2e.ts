import { apiCall } from '@/lib/api';
import type { ApiResponse, CipherEnvelope } from '@/shared/types';
import {
  b64ToBuf, bufToB64, bufToHex, bufToStr, kdbClear, kdbGet, kdbSet, strToBuf, toArrayBuffer,
} from './keystore';

export interface SigningKeys {
  enc: CryptoKeyPair;
  sig: CryptoKeyPair;
  fingerprint: string;
}

export type Plaintext = string | ArrayBuffer | Uint8Array;

let cached: SigningKeys | null = null;
let pending: Promise<SigningKeys> | null = null;
let registeredFpr: string | null = null;

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('gm:keys-cleared', () => {
    cached = null;
    pending = null;
    registeredFpr = null;
  });
}

export function requireSecureContext(): boolean {
  return typeof window !== 'undefined' && !!(window.isSecureContext && window.crypto?.subtle);
}

export async function exportPubB64(key: CryptoKey): Promise<string> {
  return bufToB64(await crypto.subtle.exportKey('spki', key));
}

export function importEncPub(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'spki', b64ToBuf(b64), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['encrypt'],
  );
}

export function importSignPub(b64: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'spki', b64ToBuf(b64), { name: 'RSA-PSS', hash: 'SHA-256' }, false, ['verify'],
  );
}

export async function fingerprintFromB64(pubB64: string): Promise<string> {
  return bufToHex(await crypto.subtle.digest('SHA-256', strToBuf(pubB64)));
}

async function generateKeys(): Promise<{ enc: CryptoKeyPair; sig: CryptoKeyPair }> {
  const enc = await crypto.subtle.generateKey(
    { name: 'RSA-OAEP', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['encrypt', 'decrypt'],
  );
  const sig = await crypto.subtle.generateKey(
    { name: 'RSA-PSS', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true, ['sign', 'verify'],
  );
  return { enc, sig };
}

export async function registerKey(keys?: SigningKeys): Promise<ApiResponse> {
  const k = keys ?? (await ensureSigningKey({ register: false }));
  const publicKey = await exportPubB64(k.enc.publicKey);
  const signingKey = await exportPubB64(k.sig.publicKey);
  const res = await apiCall('room', {
    action: 'register_key',
    public_key: publicKey,
    signing_key: signingKey,
    fingerprint: k.fingerprint,
  });
  if (!res.success) throw new Error(res.error || 'Key registration failed.');
  registeredFpr = k.fingerprint;
  return res;
}

export function ensureSigningKey(opts?: { register?: boolean }): Promise<SigningKeys> {
  if (!requireSecureContext()) {
    return Promise.reject(new Error('Signing requires a secure context (HTTPS).'));
  }
  if (cached) {
    if (opts?.register === false || registeredFpr === cached.fingerprint) {
      return Promise.resolve(cached);
    }
    const keys = cached;
    return registerKey(keys).catch(() => undefined).then(() => keys);
  }
  if (!pending) {
    pending = (async () => {
      let sig = await kdbGet<CryptoKeyPair>('sig');
      let enc = await kdbGet<CryptoKeyPair>('enc');
      if (!sig || !enc) {
        ({ enc, sig } = await generateKeys());
        await kdbSet('enc', enc);
        await kdbSet('sig', sig);
      }
      const pubB64 = await exportPubB64(enc.publicKey);
      const fingerprint = await fingerprintFromB64(pubB64);
      cached = { enc, sig, fingerprint };
      return cached;
    })().finally(() => { pending = null; });
  }
  return pending.then(async (keys) => {
    if (opts?.register !== false && registeredFpr !== keys.fingerprint) {
      try { await registerKey(keys); } catch { /* legacy common.js swallowed this */ }
    }
    return keys;
  });
}

export async function clearSigningKeys(): Promise<void> {
  cached = null;
  pending = null;
  registeredFpr = null;
  await kdbClear();
}
export const resetKeys = clearSigningKeys;

export async function signPlaintext(plaintext: Plaintext): Promise<string> {
  const { sig } = await ensureSigningKey({ register: false });
  const buf = await crypto.subtle.sign(
    { name: 'RSA-PSS', saltLength: 32 }, sig.privateKey, toArrayBuffer(plaintext),
  );
  return bufToB64(buf);
}

export async function verifySignature(
  plaintext: Plaintext,
  signatureB64: string,
  signingKeyB64: string,
): Promise<boolean> {
  try {
    const pub = await importSignPub(signingKeyB64);
    return await crypto.subtle.verify(
      { name: 'RSA-PSS', saltLength: 32 }, pub, b64ToBuf(signatureB64), toArrayBuffer(plaintext),
    );
  } catch {
    return false;
  }
}

export async function signDealTerms(
  publicId: string,
  canonicalDoc: string,
): Promise<ApiResponse> {
  const { sig, fingerprint } = await ensureSigningKey();
  const sigBuf = await crypto.subtle.sign(
    { name: 'RSA-PSS', saltLength: 32 }, sig.privateKey, strToBuf(canonicalDoc),
  );
  const res = await apiCall('deals', {
    action: 'sign',
    public_id: publicId,
    signed_doc: canonicalDoc,
    signature: bufToB64(sigBuf),
    key_fpr: fingerprint,
  });
  if (!res.success) throw new Error(res.error || 'Signing failed.');
  return res;
}

async function aesEncrypt(
  aesRaw: ArrayBuffer,
  plaintext: ArrayBuffer,
): Promise<{ iv: string; payload: string }> {
  const key = await crypto.subtle.importKey('raw', aesRaw, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  return { iv: bufToB64(iv), payload: bufToB64(ct) };
}

export async function encryptMessage(
  plaintext: Plaintext,
  peerPublicKeyB64: string,
  kind = 'text',
  reply: unknown = null,
): Promise<CipherEnvelope> {
  const aesRaw = crypto.getRandomValues(new Uint8Array(32)).buffer as ArrayBuffer;
  const { iv, payload } = await aesEncrypt(aesRaw, toArrayBuffer(plaintext));
  const peerPub = await importEncPub(peerPublicKeyB64);
  const ek = bufToB64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, peerPub, aesRaw));
  return { v: 1, kind, iv, payload, ek, reply: reply ?? null };
}
export const encryptForPeer = encryptMessage;

export interface EnvelopeRecipient { recipient_id: number; ciphertext: string; signature: string }

export async function encryptForPeers(
  plaintext: Plaintext,
  peers: Array<{ recipient_id: number; public_key: string }>,
  kind = 'text',
  reply: unknown = null,
): Promise<EnvelopeRecipient[]> {
  const buf = toArrayBuffer(plaintext);
  const aesRaw = crypto.getRandomValues(new Uint8Array(32)).buffer as ArrayBuffer;
  const { iv, payload } = await aesEncrypt(aesRaw, buf);
  const signature = await signPlaintext(buf);
  const out: EnvelopeRecipient[] = [];
  for (const peer of peers) {
    const peerPub = await importEncPub(peer.public_key);
    const ek = bufToB64(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, peerPub, aesRaw));
    const envelope: CipherEnvelope = { v: 1, kind, iv, payload, ek, reply: reply ?? null };
    out.push({ recipient_id: peer.recipient_id, ciphertext: JSON.stringify(envelope), signature });
  }
  return out;
}

export interface DecryptedEnvelope {
  kind: string;
  reply: unknown;
  plaintext: ArrayBuffer;
  text: string;
}

export async function decryptEnvelope(
  envelopeJson: string | CipherEnvelope,
  kind?: string,
): Promise<DecryptedEnvelope> {
  void kind;
  const envelope = (typeof envelopeJson === 'string'
    ? JSON.parse(envelopeJson)
    : envelopeJson) as CipherEnvelope;
  const { enc } = await ensureSigningKey({ register: false });
  const aesRaw = await crypto.subtle.decrypt(
    { name: 'RSA-OAEP' }, enc.privateKey, b64ToBuf(envelope.ek),
  );
  const key = await crypto.subtle.importKey('raw', aesRaw, 'AES-GCM', false, ['decrypt']);
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBuf(envelope.iv) }, key, b64ToBuf(envelope.payload),
  );
  return {
    kind: envelope.kind,
    reply: envelope.reply ?? null,
    plaintext,
    text: bufToStr(plaintext),
  };
}

export function decryptMessage(
  envelopeJson: string | CipherEnvelope,
  kind?: string,
): Promise<DecryptedEnvelope> {
  return decryptEnvelope(envelopeJson, kind);
}
