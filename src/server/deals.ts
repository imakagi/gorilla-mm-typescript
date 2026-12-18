import { createHash, randomBytes, randomInt } from 'node:crypto';
import { execute, query, queryOne, type Db, type Row } from './db';
import { HttpError, mbSubstr, s } from './http';
import { tonDealMemo } from './chains';
import { mysqlDatetime } from './auth';

export function sha256Hex(v: string): string {
  return createHash('sha256').update(v).digest('hex');
}

export function dealSlug(): string {
  return 'd_' + randomBytes(6).toString('hex');
}
function slugWith(prefix: string): string {
  const c = 'abcdefghijkmnpqrstuvwxyz23456789';
  let out = prefix;
  for (let i = 0; i < 8; i++) out += c[randomInt(0, c.length)];
  return out;
}
export function marketSlug(): string { return slugWith('mk'); }
export function reqSlug(): string { return slugWith('rq'); }

// 'YYYY-MM-DD HH:MM:SS' strings pass through untouched; Date -> UTC string.
export function formatMysqlDatetime(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return mysqlDatetime(v);
  return String(v);
}
export function parseMysqlUtc(v: unknown): number {
  const str = formatMysqlDatetime(v) ?? '';
  const t = Date.parse(str.replace(' ', 'T') + 'Z');
  return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
}

// Field order is the signing contract — do not reorder.
export function canonicalTerms(d: Row): string {
  return JSON.stringify({
    v: 1,
    public_id: d.public_id,
    initiator_id: Number(d.initiator_id),
    counter_id: Number(d.counter_id),
    role_initiator: d.role_initiator,
    chain: d.chain,
    asset_symbol: d.asset_symbol,
    amount: String(d.amount),
    seller_address: d.seller_address,
    description: d.description,
    deadline_at: formatMysqlDatetime(d.deadline_at),
    created_at: formatMysqlDatetime(d.created_at),
  });
}

export function dealBuyerId(deal: Row): number {
  return deal.role_initiator === 'buyer' ? Number(deal.initiator_id) : Number(deal.counter_id);
}
export function dealSellerId(deal: Row): number {
  return deal.role_initiator === 'seller' ? Number(deal.initiator_id) : Number(deal.counter_id);
}

export async function loadDealByPublic(publicId: string, conn?: Db): Promise<Row | null> {
  return queryOne('SELECT * FROM deals WHERE public_id = ?', [publicId], conn);
}

export function userCanViewDeal(user: Row, deal: Row): boolean {
  return Number(user.id) === Number(deal.initiator_id) || Number(user.id) === Number(deal.counter_id);
}

export async function dealEvent(
  dealId: number,
  actorId: number | null,
  kind: string,
  payload: Record<string, unknown> | null = null,
  conn?: Db,
): Promise<void> {
  try {
    await execute(
      'INSERT INTO deal_events (deal_id, actor_id, event_kind, payload) VALUES (?,?,?,?)',
      [dealId, actorId, kind, payload ? JSON.stringify(payload) : null],
      conn,
    );
  } catch { /* legacy swallowed */ }
}

// Atomic: status guard lives in the UPDATE. Race loser gets legacy 409.
export async function transition(
  dealId: number,
  to: string,
  from: string[],
  conn?: Db,
): Promise<boolean> {
  const placeholders = from.map(() => '?').join(',');
  const res = await execute(
    `UPDATE deals SET status = ? WHERE id = ? AND status IN (${placeholders})`,
    [to, dealId, ...from],
    conn,
  );
  if (res.affectedRows === 0) {
    throw new HttpError('Deal state changed. Reload and try again.', 409);
  }
  return true;
}

export type GuardResult =
  | { ok: true }
  | { ok: false; status: number; error: string; data: Record<string, unknown> };

export function cancelGuard(deal: Row, userId: number, nowSec = Math.floor(Date.now() / 1000)): GuardResult {
  if (!['proposed', 'accepted'].includes(deal.status)) {
    return { ok: false, status: 409, error: 'You can only cancel before funding.', data: {} };
  }
  if (deal.status === 'proposed') {
    if (userId !== Number(deal.initiator_id)) {
      return {
        ok: false,
        status: 403,
        error: "Only the proposer can cancel an un-accepted deal. If you don't want to proceed, simply don't accept.",
        data: {},
      };
    }
    return { ok: true };
  }
  const availableTs = parseMysqlUtc(deal.created_at) + 86400;
  if (nowSec < availableTs) {
    return {
      ok: false,
      status: 423,
      error: 'Cancel is locked for 24 hours after a deal is created. This protects both sides from impulsive cancellations once terms have been accepted.',
      data: {
        code: 'cancel_cooloff',
        cancel_available_at: mysqlDatetime(new Date(availableTs * 1000)),
        seconds_remaining: availableTs - nowSec,
      },
    };
  }
  return { ok: true };
}

export function disputeGuard(
  deal: Row,
  completedAt: string | null,
  nowSec = Math.floor(Date.now() / 1000),
): GuardResult {
  if (!['funded', 'delivered', 'completed'].includes(deal.status)) {
    return {
      ok: false,
      status: 409,
      error: 'Disputes can only be opened on funded, delivered, or recently completed deals.',
      data: {},
    };
  }
  if (deal.status === 'completed') {
    const base = completedAt ?? deal.updated_at ?? deal.created_at;
    if (nowSec > parseMysqlUtc(base) + 5 * 3600) {
      return {
        ok: false,
        status: 410,
        error: 'The 5-hour dispute window after release has closed. This deal is now sealed.',
        data: { code: 'dispute_window_closed' },
      };
    }
  }
  return { ok: true };
}

export async function seedsInit(dealId: number, termsHash: string, conn?: Db): Promise<{ server_seed_hash: string }> {
  const serverSeed = randomBytes(32).toString('hex');
  const serverHash = sha256Hex(serverSeed);
  try {
    await execute(
      'INSERT INTO deal_seeds (deal_id, server_seed, server_seed_hash, terms_hash) VALUES (?, ?, ?, ?)',
      [dealId, serverSeed, serverHash, termsHash],
      conn,
    );
  } catch (e) {
    // Idempotent: existing row wins, never overwrite a committed seed.
    console.error('[gorilla/seeds] init skipped:', (e as Error).message);
  }
  return { server_seed_hash: serverHash };
}

export async function seedsSetClientSeed(
  dealId: number,
  userId: number,
  initiatorId: number,
  clientSeed: string,
  conn?: Db,
): Promise<void> {
  if (!/^[0-9a-f]{32,128}$/i.test(clientSeed)) return;
  const col = userId === initiatorId ? 'client_seed_initiator' : 'client_seed_counter';
  await execute(
    `UPDATE deal_seeds SET ${col} = ? WHERE deal_id = ? AND (${col} IS NULL OR ${col} = '')`,
    [clientSeed.toLowerCase(), dealId],
    conn,
  );
}

export function combinedFingerprint(row: Row): string | null {
  if (!row.server_seed || !row.client_seed_initiator || !row.client_seed_counter || !row.terms_hash) return null;
  return sha256Hex(`${row.server_seed}|${row.client_seed_initiator}|${row.client_seed_counter}|${row.terms_hash}`);
}

export async function seedsReveal(dealId: number, conn?: Db): Promise<void> {
  const row = await queryOne('SELECT * FROM deal_seeds WHERE deal_id = ?', [dealId], conn);
  if (!row || Number(row.is_revealed) === 1) return;
  await execute(
    'UPDATE deal_seeds SET is_revealed = 1, revealed_at = NOW(), combined_fingerprint = ? WHERE deal_id = ?',
    [combinedFingerprint(row), dealId],
    conn,
  );
}

// Never leaks server_seed before reveal.
export function seedsRowToPublic(row: Row | null): Record<string, unknown> | null {
  if (!row) return null;
  const revealed = Number(row.is_revealed) === 1;
  return {
    server_seed_hash: row.server_seed_hash,
    server_seed: revealed ? row.server_seed : null,
    client_seed_initiator: row.client_seed_initiator,
    client_seed_counter: row.client_seed_counter,
    terms_hash: row.terms_hash,
    combined_fingerprint: row.combined_fingerprint,
    is_revealed: revealed,
    revealed_at: row.revealed_at,
    created_at: row.created_at,
  };
}

export async function seedsToPublic(dealId: number, conn?: Db): Promise<Record<string, unknown> | null> {
  return seedsRowToPublic(await queryOne('SELECT * FROM deal_seeds WHERE deal_id = ?', [dealId], conn));
}

// Bug 4.2#8: accept BOTH market and dashboard enum sets, store dashboard-canonical.
const CATEGORY_MAP: Record<string, string> = {
  goods: 'goods', services: 'services', digital: 'digital', account: 'account',
  code: 'code', other: 'other', physical: 'goods', crypto: 'other',
};
const CONDITION_MAP: Record<string, string> = {
  new: 'new', 'used-likenew': 'used-likenew', 'used-good': 'used-good',
  'used-fair': 'used-fair', 'n/a': 'n/a', 'like new': 'used-likenew',
  used: 'used-good', digital: 'n/a',
};
const DELIVERY_MAP: Record<string, string> = {
  digital: 'digital', shipping: 'shipping', pickup: 'pickup', inperson: 'inperson',
  'n/a': 'n/a', instant: 'digital', other: 'n/a',
};

export function normalizeListingEnums(listing: Row): {
  category: string | null;
  condition: string | null;
  delivery_method: string | null;
} {
  const cat = s(listing.category).trim().toLowerCase();
  const cond = s(listing.condition ?? listing.condition_val ?? listing.condition_text).trim().toLowerCase();
  const del = s(listing.delivery_method).trim().toLowerCase();
  return {
    category: CATEGORY_MAP[cat] ?? null,
    condition: CONDITION_MAP[cond] ?? null,
    delivery_method: DELIVERY_MAP[del] ?? null,
  };
}

export async function saveListingMeta(dealId: number, listing: Row, conn?: Db): Promise<void> {
  const enums = normalizeListingEnums(listing);
  const titleRaw = mbSubstr(s(listing.title).trim(), 0, 120);
  const title = titleRaw === '' ? null : titleRaw;
  const etaRaw = listing.delivery_eta_days ?? listing.delivery_eta;
  const eta = etaRaw !== null && etaRaw !== undefined && etaRaw !== '' && Number.isFinite(Number(etaRaw))
    ? Math.max(0, Math.min(365, Math.trunc(Number(etaRaw))))
    : null;
  const extra = listing.extra && typeof listing.extra === 'object' && !Array.isArray(listing.extra)
    ? listing.extra
    : null;
  let extraJson = extra ? JSON.stringify(extra) : null;
  if (extraJson !== null && extraJson.length > 8000) extraJson = null;

  await execute(
    `INSERT INTO deal_listing_meta
       (deal_id, title, category, condition_text, delivery_method, delivery_eta_days, extra_json)
     VALUES (?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE
       title = VALUES(title), category = VALUES(category),
       condition_text = VALUES(condition_text), delivery_method = VALUES(delivery_method),
       delivery_eta_days = VALUES(delivery_eta_days), extra_json = VALUES(extra_json)`,
    [dealId, title, enums.category, enums.condition, enums.delivery_method, eta, extraJson],
    conn,
  );

  if (Array.isArray(listing.images)) {
    await execute('DELETE FROM deal_listing_images WHERE deal_id = ?', [dealId], conn);
    let pos = 0;
    for (const img of listing.images) {
      if (pos >= 8) break;
      if (!img || typeof img !== 'object') continue;
      let b64 = '';
      let mime = 'image/jpeg';
      if (typeof img.data_url === 'string') {
        const mm = img.data_url.match(/^data:([^;]+);base64,([\s\S]+)$/);
        if (mm) { mime = mm[1]; b64 = mm[2]; }
      } else if (typeof img.b64 === 'string') {
        b64 = img.b64;
        if (typeof img.mime_type === 'string') mime = img.mime_type;
      }
      if (b64 === '' || !mime.startsWith('image/') || b64.length > 1_500_000) continue;
      const captionRaw = mbSubstr(s(img.caption).trim(), 0, 200);
      await execute(
        'INSERT INTO deal_listing_images (deal_id, position, mime_type, image_data, caption) VALUES (?,?,?,?,?)',
        [dealId, pos, mime, b64, captionRaw === '' ? null : captionRaw],
        conn,
      );
      pos++;
    }
  }
}

// Bug 4.2#3: no created_at on deal_listing_images, no updated_at on deal_listing_meta.
export async function listingToPublic(dealId: number, conn?: Db): Promise<Record<string, unknown> | null> {
  const m = await queryOne('SELECT * FROM deal_listing_meta WHERE deal_id = ?', [dealId], conn);
  if (!m) return null;
  const imgs = await query(
    `SELECT id, position, mime_type, image_data, caption
     FROM deal_listing_images WHERE deal_id = ? ORDER BY position ASC, id ASC`,
    [dealId],
    conn,
  );
  return {
    title: m.title,
    category: m.category,
    condition: m.condition_text,
    delivery_method: m.delivery_method,
    delivery_eta_days: m.delivery_eta_days !== null ? Number(m.delivery_eta_days) : null,
    extra: m.extra_json ? safeJson(m.extra_json) : null,
    images: imgs.map((img) => ({
      id: Number(img.id),
      position: Number(img.position),
      data_url: `data:${img.mime_type};base64,${img.image_data}`,
      caption: img.caption,
    })),
    updated_at: null,
  };
}

function safeJson(v: unknown): unknown {
  if (typeof v !== 'string') return v ?? null;
  try { return JSON.parse(v); } catch { return null; }
}

export function userCard(u: Row | null | undefined, signed: boolean): Record<string, unknown> {
  if (!u) return { id: null, username: null, avatar: null, verified: false, signed };
  return {
    id: Number(u.id),
    username: u.username,
    avatar: u.avatar,
    verified: !!u.verified,
    signed,
  };
}

export async function dealToPublic(d: Row, viewerId: number, conn?: Db): Promise<Record<string, unknown>> {
  const users = await query(
    'SELECT id, username, avatar, verified FROM users WHERE id IN (?, ?)',
    [Number(d.initiator_id), Number(d.counter_id)],
    conn,
  );
  const byId = new Map(users.map((u) => [Number(u.id), u]));
  const sigRows = await query('SELECT user_id, signed_at FROM deal_signatures WHERE deal_id = ?', [Number(d.id)], conn);
  const sigs = new Map(sigRows.map((r) => [Number(r.user_id), r.signed_at]));
  const buyerId = dealBuyerId(d);
  const sellerId = dealSellerId(d);

  let disputeAvailableUntil: string | null = null;
  if (d.status === 'completed') {
    const row = await queryOne(
      `SELECT created_at FROM deal_events WHERE deal_id = ? AND event_kind = 'completed'
       ORDER BY id ASC LIMIT 1`,
      [Number(d.id)],
      conn,
    );
    const confirmedAt = row?.created_at ?? d.updated_at ?? d.created_at;
    disputeAvailableUntil = mysqlDatetime(new Date((parseMysqlUtc(confirmedAt) + 5 * 3600) * 1000));
  }

  let cancelAvailableAt: string | null = null;
  if (d.status === 'accepted') {
    const ts = parseMysqlUtc(d.created_at) + 86400;
    if (ts > Math.floor(Date.now() / 1000)) cancelAvailableAt = mysqlDatetime(new Date(ts * 1000));
  }

  return {
    public_id: d.public_id,
    status: d.status,
    chain: d.chain,
    asset_symbol: d.asset_symbol,
    amount: d.amount,
    seller_address: d.seller_address,
    memo: tonDealMemo(d.public_id),
    description: d.description,
    deadline_at: d.deadline_at,
    created_at: d.created_at,
    updated_at: d.updated_at,
    tx_hash: d.tx_hash,
    tx_verified: !!d.tx_verified,
    dispute_available_at: null,
    dispute_available_until: disputeAvailableUntil,
    cancel_available_at: cancelAvailableAt,
    role_initiator: d.role_initiator,
    i_am: viewerId === Number(d.initiator_id)
      ? d.role_initiator
      : d.role_initiator === 'buyer' ? 'seller' : 'buyer',
    buyer: userCard(byId.get(buyerId), sigs.has(buyerId)),
    seller: userCard(byId.get(sellerId), sigs.has(sellerId)),
    arbiter_decision: d.arbiter_decision,
    arbiter_split_buyer_pct: d.arbiter_split_buyer_pct,
    arbiter_notes: d.arbiter_notes,
    listing: await listingToPublic(Number(d.id), conn),
  };
}
