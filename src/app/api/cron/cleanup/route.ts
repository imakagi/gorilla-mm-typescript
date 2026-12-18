import { timingSafeEqual } from 'node:crypto';
import { cleanupKey } from '@/server/env';
import { jsonErr, jsonOk } from '@/server/http';
import { runCleanup } from '@/server/cleanup';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request): Promise<Response> {
  let expected: string;
  try {
    expected = cleanupKey(); // bug 4.2#2: required prod, dev fallback with GORILLA_DEV=1
  } catch (e) {
    return jsonErr((e as Error).message, 500);
  }
  const key = new URL(req.url).searchParams.get('key') ?? '';
  const a = Buffer.from(expected);
  const b = Buffer.from(key);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return jsonErr('forbidden', 403);
  }
  try {
    const report = await runCleanup();
    const rest: Record<string, unknown> = { ...report };
    delete rest.success;
    return jsonOk(rest);
  } catch (e) {
    console.error('[gorilla/cleanup]', (e as Error).message);
    return jsonErr('cleanup failed', 500);
  }
}
