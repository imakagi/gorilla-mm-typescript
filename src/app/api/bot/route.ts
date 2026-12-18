import { execute, queryOne } from '@/server/db';
import { apiHandler, optionsHandler, HttpError, s, int } from '@/server/http';
import { verifyBotSignature } from '@/server/verify';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = optionsHandler;

// Server-to-server: raw-body HMAC is the auth, no origin guard.
export const POST = apiHandler(
  async (req, body, raw) => {
    if (!verifyBotSignature(raw, req.headers.get('x-bot-signature'))) {
      throw new HttpError('Unauthorized.', 401);
    }
    const action = s(body.action);

    switch (action) {
      case 'pending_for_tg': {
        const tgUserId = int(body.telegram_user_id);
        if (!tgUserId) throw new HttpError('Missing telegram_user_id.', 400);
        let row = await queryOne(
          `SELECT bo.id, bo.token_id, bo.user_id
           FROM bot_orders bo
           WHERE bo.telegram_user_id = ? AND bo.status = 'pending'
           ORDER BY bo.created_at ASC LIMIT 1`,
          [tgUserId],
        );
        if (!row) {
          row = await queryOne(
            `SELECT bo.id, bo.token_id, bo.user_id
             FROM bot_orders bo
             JOIN telegram_verifications tv ON tv.verification_id = bo.token_id
             WHERE tv.telegram_user_id = ? AND bo.status = 'pending'
             ORDER BY bo.created_at ASC LIMIT 1`,
            [tgUserId],
          );
        }
        if (!row) throw new HttpError('No pending order found for this user.', 404);
        await execute('UPDATE bot_orders SET telegram_user_id = ? WHERE id = ?', [
          tgUserId, Number(row.id),
        ]);
        return { data: { token_id: Number(row.token_id), user_id: Number(row.user_id) } };
      }

      default:
        throw new HttpError('Unknown action.', 400);
    }
  },
  { originGuard: false },
);
