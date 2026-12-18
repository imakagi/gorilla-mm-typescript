import { isIP } from 'node:net';
import { env, isDev, isLocalDevHost } from './env';

export class HttpError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status = 400, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

export type Body = Record<string, any>;

// PHP-ish coercions for untrusted JSON input.
export function s(v: unknown): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}
export function int(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : parseInt(s(v), 10);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}
export function byteLen(v: string): number {
  return Buffer.byteLength(v, 'utf8');
}
export function mbSubstr(v: string, start: number, len?: number): string {
  const chars = [...v];
  return chars.slice(start, len === undefined ? undefined : start + len).join('');
}

const JSON_HEADERS: Record<string, string> = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'SAMEORIGIN',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  Pragma: 'no-cache',
};

export function jsonOk(data: Record<string, unknown> = {}, status = 200): Response {
  return new Response(JSON.stringify({ success: true, ...data }), { status, headers: JSON_HEADERS });
}

export function jsonErr(
  message: string,
  status = 400,
  extra: Record<string, unknown> = {},
  logDetail?: string,
): Response {
  if (logDetail) console.error(`[gorilla] ${message} :: ${logDetail}`);
  return new Response(JSON.stringify({ success: false, error: message, ...extra }), {
    status,
    headers: JSON_HEADERS,
  });
}

export async function parseRawBody(req: Request): Promise<{ raw: string; body: Body }> {
  const raw = await req.text().catch(() => '');
  let body: Body = {};
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed;
    } catch { /* legacy: invalid JSON behaves like empty input */ }
  }
  // Legacy fell back to $_GET for action/public_id/etc; body wins.
  try {
    const url = new URL(req.url);
    for (const [k, v] of url.searchParams) if (body[k] === undefined) body[k] = v;
  } catch { /* ignore */ }
  return { raw, body };
}

export async function parseBody(req: Request): Promise<Body> {
  return (await parseRawBody(req)).body;
}

export function originAllowed(origin: string, host: string): boolean {
  if (!origin || !host) return false;
  let parts: URL;
  try {
    parts = new URL(origin);
  } catch {
    return false;
  }
  if (!parts.hostname) return false;
  const originHostPort = parts.host.toLowerCase();
  const hostHeader = host.toLowerCase();
  if (originHostPort === hostHeader) return true;
  if (parts.hostname.toLowerCase() === hostHeader.replace(/:\d+$/, '')) return true;

  const allowList = env('GORILLA_ALLOWED_ORIGINS');
  if (allowList) {
    for (const allowed of allowList.split(',')) {
      if (allowed.trim() && allowed.trim().toLowerCase() === origin.toLowerCase()) return true;
    }
  }
  if (isDev()) {
    const h = parts.hostname.toLowerCase();
    if (['localhost', '127.0.0.1', '::1'].includes(h)) return true;
    if (/\.local$/.test(h) || /\.test$/.test(h) || /^192\.168\./.test(h)) return true;
  }
  return false;
}

export function guardOrigin(req: Request): Response | null {
  const origin = req.headers.get('origin') ?? '';
  if (!origin) return null; // non-browser client; token/HMAC auth still applies
  const host = req.headers.get('host') ?? '';
  if (originAllowed(origin, host)) return null;
  return jsonErr('Origin not allowed.', 403);
}

function ipToBytes(ip: string): Buffer | null {
  const v = isIP(ip);
  if (!v) return null;
  if (v === 4) return Buffer.from(ip.split('.').map((n) => Number(n)));
  // IPv6, incl. :: compression and embedded IPv4 tail.
  let addr = ip.toLowerCase();
  const v4 = addr.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const b = v4[1].split('.').map((n) => Number(n));
    addr = addr.slice(0, addr.length - v4[1].length) +
      ((b[0] << 8) | b[1]).toString(16) + ':' + ((b[2] << 8) | b[3]).toString(16);
  }
  const [left, right] = addr.split('::');
  const l = left ? left.split(':').filter(Boolean) : [];
  const r = right !== undefined && right ? right.split(':').filter(Boolean) : [];
  const groups = right === undefined ? l : [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill('0'), ...r];
  if (groups.length !== 8) return null;
  const buf = Buffer.alloc(16);
  groups.forEach((g, i) => buf.writeUInt16BE(parseInt(g, 16) || 0, i * 2));
  return buf;
}

export function ipInCidr(ip: string, cidr: string): boolean {
  if (!cidr.includes('/')) return ip === cidr;
  const [subnet, bitsStr] = cidr.split('/', 2);
  const bits = parseInt(bitsStr, 10);
  const ipBin = ipToBytes(ip);
  const subnetBin = ipToBytes(subnet);
  if (!ipBin || !subnetBin || ipBin.length !== subnetBin.length) return false;
  if (!Number.isFinite(bits) || bits < 0 || bits > ipBin.length * 8) return false;
  const bytes = Math.floor(bits / 8);
  const rem = bits % 8;
  for (let i = 0; i < bytes; i++) if (ipBin[i] !== subnetBin[i]) return false;
  if (rem === 0) return true;
  const mask = (0xff << (8 - rem)) & 0xff;
  return (ipBin[bytes] & mask) === (subnetBin[bytes] & mask);
}

function remoteAddrTrusted(remote: string): boolean {
  const list = env('GORILLA_TRUSTED_PROXIES');
  if (!list || !remote) return false;
  return list.split(',').some((c) => c.trim() && ipInCidr(remote, c.trim()));
}

export function clientIp(req: Request): string {
  const remote = s((req as any).ip) || '';
  // Next doesn't expose the socket address; configuring GORILLA_TRUSTED_PROXIES
  // is the operator's assertion that a trusted proxy sets CF/XFF headers.
  const trustForwarded = remote ? remoteAddrTrusted(remote) : env('GORILLA_TRUSTED_PROXIES') !== '';
  if (trustForwarded) {
    const cf = req.headers.get('cf-connecting-ip') ?? '';
    if (isIP(cf)) return cf;
    const xff = req.headers.get('x-forwarded-for') ?? '';
    const first = xff.split(',')[0]?.trim() ?? '';
    if (isIP(first)) return first;
  }
  return isIP(remote) ? remote : '0.0.0.0';
}

export function tgEscape(v: unknown): string {
  return s(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function maskEmail(email: string): string {
  const at = email.indexOf('@');
  if (at < 0) return email;
  const user = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (!user || !domain) return email;
  return user.slice(0, 2) + '*'.repeat(Math.max(1, user.length - 2)) + '@' + domain;
}

function isDbError(e: any): boolean {
  const code = s(e?.code);
  return code.startsWith('ER_') || ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'PROTOCOL_CONNECTION_LOST'].includes(code);
}

export function handleError(e: unknown, req: Request): Response {
  if (e instanceof HttpError) return jsonErr(e.message, e.status, e.data);
  const err = e as Error;
  console.error('[gorilla] uncaught:', err?.stack ?? err);
  const host = req.headers.get('host');
  if (isLocalDevHost(host)) {
    return jsonErr(err?.message ?? 'Error', isDbError(e) ? 503 : 500, { _debug: 'localhost' });
  }
  if (isDbError(e)) return jsonErr('Service unavailable. Please try again in a moment.', 503);
  if (err?.message?.startsWith('Server misconfigured')) return jsonErr(err.message, 500);
  return jsonErr('Something went wrong. Please try again.', 500);
}

type Handler = (req: Request, body: Body, raw: string) => Promise<Response | Record<string, unknown>>;

// Shared POST plumbing: origin guard, body parse, envelope, error masking, CORS.
export function apiHandler(fn: Handler, opts: { originGuard?: boolean } = {}) {
  return async (req: Request): Promise<Response> => {
    let res: Response;
    try {
      if (opts.originGuard !== false) {
        const blocked = guardOrigin(req);
        if (blocked) return withCors(blocked, req);
      }
      const { raw, body } = await parseRawBody(req);
      const out = await fn(req, body, raw);
      res = out instanceof Response ? out : jsonOk(out);
    } catch (e) {
      res = handleError(e, req);
    }
    return withCors(res, req);
  };
}

function withCors(res: Response, req: Request): Response {
  const origin = req.headers.get('origin') ?? '';
  const host = req.headers.get('host') ?? '';
  if (!origin || !originAllowed(origin, host)) return res;
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Vary', 'Origin');
  headers.set('Access-Control-Allow-Credentials', 'true');
  headers.set('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With, X-Bot-Signature');
  return new Response(res.body, { status: res.status, headers });
}

export function optionsHandler(req: Request): Response {
  return withCors(new Response(null, { status: 204 }), req);
}
