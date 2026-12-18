import { execute, query, queryOne } from '@/server/db';
import { apiHandler, optionsHandler, HttpError, s, int, byteLen } from '@/server/http';
import { requireUser } from '@/server/auth';
import { chainById, chainValidateAddress } from '@/shared/chains';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = optionsHandler;

export const POST = apiHandler(async (_req, body) => {
  const action = s(body.action);
  const token = s(body.token);

  switch (action) {
    case 'list': {
      const user = await requireUser(token);
      const rows = await query(
        `SELECT id, chain, address, label, is_default, created_at
         FROM user_wallets WHERE user_id = ? ORDER BY chain, is_default DESC, id ASC`,
        [Number(user.id)],
      );
      return {
        wallets: rows.map((w) => ({
          id: Number(w.id),
          chain: w.chain,
          address: w.address,
          label: w.label,
          is_default: !!w.is_default,
          created_at: w.created_at,
        })),
      };
    }

    case 'add': {
      const user = await requireUser(token);
      const chain = s(body.chain).trim();
      const address = s(body.address).replace(/\s+/g, '');
      const label = s(body.label).trim();
      const meta = chainById(chain);
      if (!meta) throw new HttpError('Pick a supported chain.', 400);
      if (!chainValidateAddress(chain, address)) {
        throw new HttpError(`That doesn't look like a valid ${meta.name} address.`, 400);
      }
      if (label !== '' && byteLen(label) > 60) throw new HttpError('Label is too long.', 400);
      const count = await queryOne(
        'SELECT COUNT(*) AS n FROM user_wallets WHERE user_id = ? AND chain = ?',
        [Number(user.id), chain],
      );
      const isFirst = Number(count?.n ?? 0) === 0;
      try {
        const res = await execute(
          'INSERT INTO user_wallets (user_id, chain, address, label, is_default) VALUES (?, ?, ?, ?, ?)',
          [Number(user.id), chain, address, label || null, isFirst ? 1 : 0],
        );
        return { id: res.insertId };
      } catch (e: any) {
        if (e?.code === 'ER_DUP_ENTRY' || e?.errno === 1062) {
          throw new HttpError("You've already saved that address.", 409);
        }
        throw e;
      }
    }

    case 'remove': {
      const user = await requireUser(token);
      const id = int(body.id);
      if (!id) throw new HttpError('Missing id.', 400);
      const res = await execute(
        'DELETE FROM user_wallets WHERE id = ? AND user_id = ?',
        [id, Number(user.id)],
      );
      return { removed: res.affectedRows > 0 };
    }

    case 'set_default': {
      const user = await requireUser(token);
      const id = int(body.id);
      if (!id) throw new HttpError('Missing id.', 400);
      const row = await queryOne(
        'SELECT chain FROM user_wallets WHERE id = ? AND user_id = ?',
        [id, Number(user.id)],
      );
      if (!row) throw new HttpError('Wallet not found.', 404);
      await execute(
        'UPDATE user_wallets SET is_default = 0 WHERE user_id = ? AND chain = ?',
        [Number(user.id), row.chain],
      );
      await execute(
        'UPDATE user_wallets SET is_default = 1 WHERE id = ? AND user_id = ?',
        [id, Number(user.id)],
      );
      return { id };
    }

    default:
      throw new HttpError('Unknown action.', 400);
  }
});
