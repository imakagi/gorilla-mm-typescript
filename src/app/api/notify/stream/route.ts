import { query, queryOne } from '@/server/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache, no-store',
  'X-Accel-Buffering': 'no',
  Connection: 'keep-alive',
};

function errorStream(message: string): Response {
  return new Response(`event: error\ndata: ${JSON.stringify({ error: message })}\n\n`, {
    headers: SSE_HEADERS,
  });
}

export async function GET(req: Request): Promise<Response> {
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!token) return errorStream('no token');

  let user = null;
  try {
    user = await queryOne(
      `SELECT u.id FROM users u JOIN sessions s ON s.user_id = u.id
       WHERE s.id = ? AND s.expires_at > NOW()`,
      [token],
    );
  } catch { /* unauthorized below */ }
  if (!user) return errorStream('unauthorized');

  const userId = Number(user.id);
  let maxId = 0;
  try {
    const bs = await queryOne(
      'SELECT COALESCE(MAX(id),0) AS m FROM notifications WHERE user_id = ?',
      [userId],
    );
    maxId = Number(bs?.m ?? 0);
  } catch { /* start from 0 */ }

  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | null = null;
  let pingCount = 0;
  const started = Date.now();
  const MAX_MS = 55_000;

  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        try { controller.enqueue(encoder.encode(chunk)); } catch { cleanup(); }
      };
      const cleanup = () => {
        if (timer) clearInterval(timer);
        timer = null;
        req.signal.removeEventListener('abort', onAbort);
      };
      const close = () => {
        cleanup();
        try { controller.close(); } catch { /* already closed */ }
      };
      const onAbort = () => close();
      req.signal.addEventListener('abort', onAbort);

      send(`event: ping\ndata: ${JSON.stringify({ t: Math.floor(Date.now() / 1000) })}\n\n`);

      let polling = false;
      timer = setInterval(async () => {
        if (req.signal.aborted) { close(); return; }
        if (Date.now() - started >= MAX_MS) {
          send(`event: ping\ndata: ${JSON.stringify({ t: Math.floor(Date.now() / 1000), reconnect: true })}\n\n`);
          close();
          return;
        }
        if (polling) return;
        polling = true;
        try {
          const rows = await query(
            `SELECT id, kind, title, body, link, created_at
             FROM notifications WHERE user_id = ? AND id > ?
             ORDER BY id ASC LIMIT 20`,
            [userId, maxId],
          );
          for (const row of rows) {
            const id = Number(row.id);
            if (id > maxId) maxId = id;
            const payload = JSON.stringify({
              id,
              kind: row.kind,
              title: row.title,
              body: row.body,
              link: row.link,
              created_at: row.created_at,
            });
            send(`id: ${id}\nevent: notification\ndata: ${payload}\n\n`);
          }
        } catch { /* next tick retries, legacy parity */ }
        polling = false;
        pingCount++;
        if (pingCount % 20 === 0) {
          send(`event: ping\ndata: ${JSON.stringify({ t: Math.floor(Date.now() / 1000) })}\n\n`);
        }
      }, 1500);
    },
    cancel() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}
