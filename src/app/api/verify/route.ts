import { timingSafeEqual } from 'node:crypto';
import { execute, queryOne, withTransaction, type Row } from '@/server/db';
import { requiredEnv } from '@/server/env';
import { apiHandler, optionsHandler, HttpError, s, int } from '@/server/http';
import { rateLimit } from '@/server/rateLimit';
import { mysqlDatetime } from '@/server/auth';
import {
  generateVerifyCode, codeFromNonce, verifyBotSignature,
  getLockout, lockoutMessage, lockoutForFailCount,
} from '@/server/verify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = optionsHandler;

async function userFromToken(token: string): Promise<Row | null> {
  if (!token || token.length < 32) return null;
  return queryOne(
    `SELECT u.id, u.username, u.verified, u.two_fa_enabled
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > NOW() LIMIT 1`,
    [token],
  );
}

async function authed(token: string): Promise<Row> {
  const user = await userFromToken(token);
  if (!user) throw new HttpError('Not authenticated.', 401);
  return user;
}

export const POST = apiHandler(async (req, body, raw) => {
  const action = s(body.action);
  const token = s(body.token);

  switch (action) {
    case 'status': {
      const user = await authed(token);
      if (Number(user.verified) === 1) return { verified: true };
      const lockout = await getLockout(Number(user.id));
      if (lockout) {
        return { verified: false, locked_out: true, lockout_message: lockoutMessage(lockout) };
      }
      const active = await queryOne(
        `SELECT id, expires_at FROM verification_tokens
         WHERE user_id = ? AND is_used = 0 AND is_cancelled = 0
           AND expires_at > NOW() LIMIT 1`,
        [Number(user.id)],
      );
      return {
        verified: false,
        locked_out: false,
        has_active_token: !!active,
        token_expires_at: active ? active.expires_at : null,
      };
    }

    case 'request': {
      const user = await authed(token);
      if (Number(user.verified) === 1) throw new HttpError('Already verified.', 400);
      const lockout = await getLockout(Number(user.id));
      if (lockout) throw new HttpError(lockoutMessage(lockout), 403);
      if (!rateLimit(`verify_request_uid:${Number(user.id)}`, 1, 30)) {
        throw new HttpError('Please wait a moment and try again.', 429);
      }
      const existing = await queryOne(
        `SELECT id, expires_at FROM verification_tokens
         WHERE user_id = ? AND is_used = 0 AND is_cancelled = 0
           AND expires_at > NOW() LIMIT 1`,
        [Number(user.id)],
      );
      if (existing) {
        return {
          token_id: Number(existing.id),
          expires_at: existing.expires_at,
          message: 'Verification code already pending — check your Telegram bot.',
        };
      }

      const expiresAt = mysqlDatetime(new Date(Date.now() + 30 * 24 * 3600 * 1000));
      let tokenId = 0;
      try {
        // Bug 4.2#5: populate NOT NULL code/code_hash; UNIQUE(user_id) means any
        // expired/cancelled/used row must go before inserting the fresh token.
        await withTransaction(async (conn) => {
          await execute('DELETE FROM verification_tokens WHERE user_id = ?', [Number(user.id)], conn);
          for (let attempt = 0; attempt < 3; attempt++) {
            const gen = generateVerifyCode();
            try {
              const res = await execute(
                `INSERT INTO verification_tokens
                   (user_id, code, code_hash, code_nonce, code_hmac, username_at_issue, expires_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [Number(user.id), gen.code, gen.codeHash, gen.nonce, gen.hmac, user.username, expiresAt],
                conn,
              );
              tokenId = res.insertId;
              break;
            } catch (e: any) {
              if ((e?.code === 'ER_DUP_ENTRY' || e?.errno === 1062) && attempt < 2) continue;
              throw e;
            }
          }
          await execute(
            `INSERT INTO bot_orders (user_id, token_id, order_type, status)
             VALUES (?, ?, 'verification', 'pending')`,
            [Number(user.id), tokenId],
            conn,
          );
        });
      } catch (e) {
        console.error('[gorilla/verify] request failed:', (e as Error).message);
        throw new HttpError('Could not generate code. Please retry.', 500);
      }
      return {
        token_id: tokenId,
        expires_at: expiresAt,
        message: 'Verification code generated — your Telegram bot will deliver it after payment.',
      };
    }

    case 'redeem': {
      const code = s(body.code).trim().toUpperCase();
      const user = await authed(token);
      if (!code || code.length !== 9 || !/^[A-F0-9]+$/.test(code)) {
        throw new HttpError('Code must be 9 hex characters.', 400);
      }
      if (Number(user.verified) === 1) throw new HttpError('Already verified.', 400);
      const lockout = await getLockout(Number(user.id));
      if (lockout) throw new HttpError(lockoutMessage(lockout), 403);
      if (!rateLimit(`verify_redeem_uid:${Number(user.id)}`, 30, 60)) {
        throw new HttpError('Too many attempts — slow down.', 429);
      }
      const vt = await queryOne(
        `SELECT id, code_nonce, code_hmac, fail_count FROM verification_tokens
         WHERE user_id = ? AND is_used = 0 AND is_cancelled = 0
           AND expires_at > NOW() LIMIT 1`,
        [Number(user.id)],
      );
      if (!vt) throw new HttpError('No active verification code. Request one first.', 400);

      const expected = codeFromNonce(s(vt.code_nonce), requiredEnv('VERIFY_BOT_SECRET'));
      const a = Buffer.from(expected);
      const b = Buffer.from(code);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        const failCount = Number(vt.fail_count) + 1;
        await execute(
          'UPDATE verification_tokens SET fail_count = ?, last_fail_at = NOW() WHERE id = ?',
          [failCount, Number(vt.id)],
        );
        const spec = lockoutForFailCount(failCount);
        if (spec) {
          const until = spec.days
            ? mysqlDatetime(new Date(Date.now() + spec.days * 24 * 3600 * 1000))
            : null;
          await execute(
            'INSERT INTO verification_lockouts (user_id, is_permanent, reason, expires_at) VALUES (?, ?, ?, ?)',
            [Number(user.id), spec.permanent ? 1 : 0, spec.reason, until],
          );
          throw new HttpError(spec.error, 403);
        }
        const remaining = Math.max(0, 3 - (failCount % 3));
        throw new HttpError(`Invalid code. ${remaining} attempt(s) before lockout.`, 401);
      }

      try {
        await withTransaction(async (conn) => {
          await execute(
            'UPDATE verification_tokens SET is_used = 1, used_at = NOW() WHERE id = ?',
            [Number(vt.id)],
            conn,
          );
          await execute('UPDATE users SET verified = 1 WHERE id = ?', [Number(user.id)], conn);
        });
      } catch (e) {
        console.error('[gorilla/verify] redeem commit failed:', (e as Error).message);
        throw new HttpError('Server error. Please retry.', 500);
      }
      return { verified: true, message: 'Account verified.' };
    }

    case 'deliver': {
      if (!verifyBotSignature(raw, req.headers.get('x-bot-signature'))) {
        throw new HttpError('Unauthorized.', 401);
      }
      const tokenId = int(body.token_id);
      const tgUserId = int(body.telegram_user_id);
      if (!tokenId || !tgUserId) {
        throw new HttpError('Missing token_id or telegram_user_id.', 400);
      }
      const vt = await queryOne(
        `SELECT vt.id, vt.code_nonce, vt.username_at_issue, vt.expires_at,
                bo.id AS order_id, bo.telegram_user_id AS bound_tg
         FROM verification_tokens vt
         JOIN bot_orders bo ON bo.token_id = vt.id
         WHERE vt.id = ?
           AND vt.is_used = 0 AND vt.is_cancelled = 0
           AND vt.expires_at > NOW()
           AND bo.status = 'pending'
         LIMIT 1`,
        [tokenId],
      );
      if (!vt) throw new HttpError('Token not found or already used.', 404);
      if (vt.bound_tg !== null && Number(vt.bound_tg) !== tgUserId) {
        console.error(`[gorilla/verify] deliver mismatch: token=${tokenId}`);
        throw new HttpError('Order belongs to a different Telegram user.', 403);
      }
      const code = codeFromNonce(s(vt.code_nonce), requiredEnv('VERIFY_BOT_SECRET'));
      try {
        await withTransaction(async (conn) => {
          await execute(
            `UPDATE bot_orders SET status = 'delivered', delivered_at = NOW(), telegram_user_id = ?
             WHERE id = ?`,
            [tgUserId, Number(vt.order_id)],
            conn,
          );
          await execute(
            `UPDATE telegram_verifications SET telegram_user_id = ?, sent_at = NOW()
             WHERE verification_id = ?`,
            [tgUserId, tokenId],
            conn,
          );
        });
      } catch (e) {
        console.error('[gorilla/verify] deliver commit failed:', (e as Error).message);
        throw new HttpError('Server error. Please retry.', 500);
      }
      return { code, username: vt.username_at_issue, expires_at: vt.expires_at };
    }

    default:
      throw new HttpError('Unknown action.', 400);
  }
});
