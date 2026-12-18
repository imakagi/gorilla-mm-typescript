import { execute, query, queryOne } from '@/server/db';
import { apiHandler, optionsHandler, HttpError, s, int } from '@/server/http';
import { requireUser } from '@/server/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = optionsHandler;

// Bug 4.2#1 fixed: requireUser uses the shared pool, no $pdo ordering issue.
export const POST = apiHandler(async (_req, body) => {
  const action = s(body.action);
  const token = s(body.token);

  switch (action) {
    case 'list': {
      const user = await requireUser(token);
      const sinceId = int(body.since_id);
      const rows = sinceId > 0
        ? await query(
            `SELECT id, kind, title, body, link, read_at, created_at
             FROM notifications WHERE user_id = ? AND id > ?
             ORDER BY id DESC LIMIT 30`,
            [Number(user.id), sinceId],
          )
        : await query(
            `SELECT id, kind, title, body, link, read_at, created_at
             FROM notifications WHERE user_id = ?
             ORDER BY id DESC LIMIT 30`,
            [Number(user.id)],
          );
      const cnt = await queryOne(
        'SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL',
        [Number(user.id)],
      );
      const items = rows.map((r) => ({
        id: Number(r.id),
        kind: r.kind,
        title: r.title,
        body: r.body,
        link: r.link,
        read: r.read_at !== null,
        created_at: r.created_at,
      }));
      return {
        items,
        unread_count: Number(cnt?.c ?? 0),
        max_id: items.reduce((m, it) => Math.max(m, it.id), 0),
      };
    }

    case 'mark_read': {
      const user = await requireUser(token);
      const id = int(body.id);
      if (id <= 0) throw new HttpError('Bad id.', 400);
      await execute(
        'UPDATE notifications SET read_at = NOW() WHERE id = ? AND user_id = ? AND read_at IS NULL',
        [id, Number(user.id)],
      );
      return { message: 'OK' };
    }

    case 'mark_all_read': {
      const user = await requireUser(token);
      await execute(
        'UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL',
        [Number(user.id)],
      );
      return { message: 'OK' };
    }

    case 'clear_all': {
      const user = await requireUser(token);
      await execute('DELETE FROM notifications WHERE user_id = ?', [Number(user.id)]);
      return { message: 'Cleared.' };
    }

    default:
      throw new HttpError('Unknown action.', 400);
  }
});
