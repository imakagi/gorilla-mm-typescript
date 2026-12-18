import { createHash } from 'node:crypto';
import { execute, query, queryOne, type Row } from '@/server/db';
import { apiHandler, optionsHandler, HttpError, s, int, byteLen } from '@/server/http';
import { requireUser } from '@/server/auth';
import { appNotify } from '@/server/notifications';
import { opportunisticCleanup, LOG_RETENTION_HOURS } from '@/server/cleanup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = optionsHandler;

const ELIGIBLE = ['accepted', 'funded', 'delivered', 'completed', 'disputed', 'resolved'];
const CHAT_UPLOAD_MAX_BYTES = 4 * 1024 * 1024;

async function requireChatDeal(user: Row, publicId: string): Promise<Row> {
  if (publicId === '') throw new HttpError('No deal specified.', 400);
  const deal = await queryOne('SELECT * FROM deals WHERE public_id = ?', [publicId]);
  if (!deal) throw new HttpError('Deal not found.', 404);
  const uid = Number(user.id);
  if (uid !== Number(deal.initiator_id) && uid !== Number(deal.counter_id)) {
    throw new HttpError('You are not a party to this deal.', 403);
  }
  if (!ELIGIBLE.includes(deal.status)) {
    throw new HttpError('Chat for this deal is not unlocked yet.', 409, { status: deal.status });
  }
  return deal;
}

function counterpartyId(deal: Row, myId: number): number {
  return myId === Number(deal.initiator_id) ? Number(deal.counter_id) : Number(deal.initiator_id);
}

async function getOrCreateDealRoom(dealId: number): Promise<number> {
  const name = `deal_${dealId}`;
  const row = await queryOne('SELECT id FROM chat_rooms WHERE name = ?', [name]);
  if (row) return Number(row.id);
  try {
    const res = await execute('INSERT INTO chat_rooms (name) VALUES (?)', [name]);
    return res.insertId;
  } catch {
    const again = await queryOne('SELECT id FROM chat_rooms WHERE name = ?', [name]);
    if (again) return Number(again.id);
    throw new Error('Could not create chat room.');
  }
}

export const POST = apiHandler(async (_req, body) => {
  const action = s(body.action);
  const token = s(body.token);

  switch (action) {
    case 'register_key': {
      const user = await requireUser(token);
      const username = s(user.username).trim();
      if (username === '') throw new HttpError('Set a username in your account first.', 400);
      const publicKey = s(body.public_key).trim();
      const signingKey = s(body.signing_key).trim();
      const fingerprint = s(body.fingerprint).trim();
      if (publicKey.length < 200 || publicKey.length > 4096) {
        throw new HttpError('Bad public key length.', 400);
      }
      if (signingKey.length < 200 || signingKey.length > 4096) {
        throw new HttpError('Bad signing key length.', 400);
      }
      const expected = createHash('sha256').update(publicKey).digest('hex');
      if (expected !== fingerprint.toLowerCase()) {
        throw new HttpError('Fingerprint mismatch — refusing to register.', 400);
      }
      await execute(
        `INSERT INTO user_keys (user_id, nickname, public_key, signing_key, fingerprint)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE nickname = VALUES(nickname),
                                 public_key = VALUES(public_key),
                                 signing_key = VALUES(signing_key),
                                 fingerprint = VALUES(fingerprint)`,
        [Number(user.id), username, publicKey, signingKey, expected],
      );
      return { fingerprint: expected, username };
    }

    case 'chat_inbox': {
      const user = await requireUser(token);
      await opportunisticCleanup();
      const placeholders = ELIGIBLE.map(() => '?').join(',');
      const rows = await query(
        `SELECT d.*,
                ui.username AS i_username, ui.avatar AS i_avatar, ui.verified AS i_verified,
                uc.username AS c_username, uc.avatar AS c_avatar, uc.verified AS c_verified
         FROM deals d
         JOIN users ui ON ui.id = d.initiator_id
         JOIN users uc ON uc.id = d.counter_id
         WHERE (d.initiator_id = ? OR d.counter_id = ?)
           AND d.status IN (${placeholders})
         ORDER BY d.updated_at DESC LIMIT 200`,
        [Number(user.id), Number(user.id), ...ELIGIBLE],
      );
      const readMap = new Map<number, number>();
      if (rows.length) {
        const reads = await query(
          'SELECT deal_id, last_seen_id FROM deal_chat_reads WHERE user_id = ?',
          [Number(user.id)],
        );
        for (const r of reads) readMap.set(Number(r.deal_id), Number(r.last_seen_id));
      }
      const threads = [];
      for (const d of rows) {
        const iAmInitiator = Number(d.initiator_id) === Number(user.id);
        const other = iAmInitiator
          ? { username: d.c_username, avatar: d.c_avatar, verified: !!d.c_verified }
          : { username: d.i_username, avatar: d.i_avatar, verified: !!d.i_verified };
        const lastSeen = readMap.get(Number(d.id)) ?? 0;
        const unreadRow = await queryOne(
          `SELECT COUNT(*) AS c FROM chat_messages
           WHERE deal_id = ? AND recipient_id = ? AND id > ?
             AND created_at > (NOW() - INTERVAL ${LOG_RETENTION_HOURS} HOUR)`,
          [Number(d.id), Number(user.id), lastSeen],
        );
        const lastRow = await queryOne(
          `SELECT MAX(created_at) AS m FROM chat_messages
           WHERE deal_id = ?
             AND created_at > (NOW() - INTERVAL ${LOG_RETENTION_HOURS} HOUR)`,
          [Number(d.id)],
        );
        threads.push({
          public_id: d.public_id,
          status: d.status,
          asset_symbol: d.asset_symbol,
          amount: d.amount,
          description: d.description,
          updated_at: d.updated_at,
          last_msg_at: lastRow?.m ?? null,
          unread: Number(unreadRow?.c ?? 0),
          other,
        });
      }
      return { threads, self_id: Number(user.id) };
    }

    case 'peers': {
      const user = await requireUser(token);
      const publicId = s(body.deal ?? body.room).trim();
      if (publicId.startsWith('deal_')) {
        throw new HttpError('Pass the deal public_id, not the room name.', 400);
      }
      const deal = await requireChatDeal(user, publicId);
      await opportunisticCleanup();
      const otherId = counterpartyId(deal, Number(user.id));
      const rows = await query(
        `SELECT k.user_id, u.username AS username, k.public_key, k.signing_key, k.fingerprint,
                u.avatar AS avatar, u.verified AS verified
         FROM user_keys k JOIN users u ON u.id = k.user_id
         WHERE k.user_id IN (?, ?)
         ORDER BY (k.user_id = ?) DESC`,
        [otherId, Number(user.id), otherId],
      );
      return {
        peers: rows.map((p) => ({
          user_id: Number(p.user_id),
          nickname: p.username,
          username: p.username,
          avatar: p.avatar,
          verified: !!p.verified,
          public_key: p.public_key,
          signing_key: p.signing_key,
          fingerprint: p.fingerprint,
        })),
        self_id: Number(user.id),
        deal_id: Number(deal.id),
        deal_public: deal.public_id,
        deal_status: deal.status,
      };
    }

    case 'send': {
      const user = await requireUser(token);
      const deal = await requireChatDeal(user, s(body.deal).trim());
      const roomId = await getOrCreateDealRoom(Number(deal.id));
      const kind = s(body.kind ?? 'text') === 'image' ? 'image' : 'text';
      const envelope = body.envelope;
      const msgGroup = s(body.msg_group).trim();
      if (!Array.isArray(envelope) || envelope.length === 0) {
        throw new HttpError('No recipients in envelope.', 400);
      }
      if (envelope.length > 4) throw new HttpError('Too many recipients for a deal chat.', 400);
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(msgGroup)) throw new HttpError('Bad msg_group.', 400);
      const username = s(user.username).trim();
      if (username === '') throw new HttpError('Set a username first.', 400);
      const keyRow = await queryOne('SELECT fingerprint FROM user_keys WHERE user_id = ?', [Number(user.id)]);
      if (!keyRow) throw new HttpError('Register your key first.', 400);

      const allowed = [Number(deal.initiator_id), Number(deal.counter_id)];
      const valid: { rid: number; cipher: string; sig: string }[] = [];
      for (const envItem of envelope) {
        const rid = int(envItem?.recipient_id);
        const cipher = s(envItem?.ciphertext);
        const sig = s(envItem?.signature);
        if (rid <= 0 || cipher === '' || sig === '') continue;
        if (!allowed.includes(rid)) continue;
        if (byteLen(cipher) > CHAT_UPLOAD_MAX_BYTES) {
          throw new HttpError('Encrypted payload too large.', 413);
        }
        valid.push({ rid, cipher, sig });
      }
      const ids: number[] = [];
      for (const v of valid) {
        const res = await execute(
          `INSERT INTO chat_messages
             (room_id, deal_id, sender_id, sender_nickname, sender_fpr,
              recipient_id, msg_group, kind, ciphertext, signature)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [roomId, Number(deal.id), Number(user.id), username, keyRow.fingerprint,
            v.rid, msgGroup, kind, v.cipher, v.sig],
        );
        ids.push(res.insertId);
      }
      if (ids.length > 0) {
        await appNotify(
          counterpartyId(deal, Number(user.id)), 'chat_message',
          `New message from @${username}`,
          `Deal ${deal.public_id}`,
          `chat.html?d=${deal.public_id}`,
        );
      }
      return { inserted: ids.length, ids };
    }

    case 'poll': {
      const user = await requireUser(token);
      const deal = await requireChatDeal(user, s(body.deal).trim());
      const since = int(body.since);
      await opportunisticCleanup();
      const messages = await query(
        `SELECT id, sender_id, sender_nickname, sender_fpr, msg_group,
                kind, ciphertext, signature, created_at
         FROM chat_messages
         WHERE deal_id = ? AND recipient_id = ? AND id > ?
           AND created_at > (NOW() - INTERVAL ${LOG_RETENTION_HOURS} HOUR)
         ORDER BY id ASC LIMIT 200`,
        [Number(deal.id), Number(user.id), since],
      );
      return { messages, self_id: Number(user.id) };
    }

    case 'history': {
      const user = await requireUser(token);
      const deal = await requireChatDeal(user, s(body.deal).trim());
      const messages = await query(
        `SELECT id, sender_id, sender_nickname, sender_fpr, msg_group,
                kind, ciphertext, signature, created_at
         FROM chat_messages
         WHERE deal_id = ? AND recipient_id = ?
           AND created_at > (NOW() - INTERVAL ${LOG_RETENTION_HOURS} HOUR)
         ORDER BY id ASC LIMIT 500`,
        [Number(deal.id), Number(user.id)],
      );
      return { messages, self_id: Number(user.id) };
    }

    case 'mark_read': {
      const user = await requireUser(token);
      const deal = await requireChatDeal(user, s(body.deal).trim());
      const lastSeen = Math.max(0, int(body.last_seen_id));
      await execute(
        `INSERT INTO deal_chat_reads (deal_id, user_id, last_seen_id)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE last_seen_id = GREATEST(last_seen_id, VALUES(last_seen_id))`,
        [Number(deal.id), Number(user.id), lastSeen],
      );
      return { deal: deal.public_id, last_seen_id: lastSeen };
    }

    case 'reset_key': {
      const user = await requireUser(token);
      await execute('DELETE FROM user_keys WHERE user_id = ?', [Number(user.id)]);
      await execute(
        'DELETE FROM chat_messages WHERE sender_id = ? OR recipient_id = ?',
        [Number(user.id), Number(user.id)],
      );
      return { message: 'Key reset.' };
    }

    default:
      throw new HttpError('Unknown action.', 400);
  }
});
