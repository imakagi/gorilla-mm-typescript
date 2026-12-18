import type { ApiResponse } from '@/shared/types';

export type Endpoint =
  | 'auth' | 'deals' | 'market' | 'room' | 'wallets'
  | 'notifications' | 'notify' | 'verify' | 'bot';

export function getToken(): string | null {
  try { return localStorage.getItem('gm_token'); } catch { return null; }
}
export function setToken(token: string): void {
  try { localStorage.setItem('gm_token', token); } catch { /* ignore */ }
}
export function clearToken(): void {
  try { localStorage.removeItem('gm_token'); } catch { /* ignore */ }
}

function endpointPath(endpoint: Endpoint | string): string {
  const e = String(endpoint);
  if (e.startsWith('/api/') || e.startsWith('http://') || e.startsWith('https://')) return e;
  const legacy = e.replace(/^\.?\/?php\//, '').replace(/\.php$/, '');
  return `/api/${legacy.replace(/^\//, '')}`;
}

export async function apiCall<T = Record<string, unknown>>(
  endpoint: Endpoint | string,
  body: Record<string, unknown> = {},
): Promise<ApiResponse<T>> {
  const payload: Record<string, unknown> = { ...body };
  if (payload.token === undefined) {
    const token = getToken();
    if (token) payload.token = token;
  }
  let res: Response;
  try {
    res = await fetch(endpointPath(endpoint), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    return { success: false, error: 'Cannot reach server. Check your internet connection.' } as unknown as ApiResponse<T>;
  }

  const text = await res.text().catch(() => '');
  const trimmed = text.trim().toLowerCase();
  if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.includes('aes.js')) {
    return {
      success: false,
      error: 'Host is verifying your browser. Wait a few seconds and try again.',
      _challenge: true,
    } as unknown as ApiResponse<T>;
  }

  let parsed: ApiResponse<T> | null = null;
  try { parsed = JSON.parse(text) as ApiResponse<T>; } catch { /* handled below */ }

  if (res.status === 401) {
    const hadToken = !!getToken();
    const isAuthEndpoint = endpointPath(endpoint) === '/api/auth';
    const isLoginAttempt = isAuthEndpoint
      && !!parsed && (parsed.error || '').toLowerCase().includes('username');
    if (hadToken && !isLoginAttempt) {
      clearToken();
      const here = (window.location.pathname.split('/').pop() || '').toLowerCase();
      if (!['', 'login', 'login.html', 'index', 'index.html'].includes(here)) {
        window.location.replace('/login');
        return { success: false, error: 'Session expired.' } as ApiResponse<T>;
      }
    }
    return parsed || ({ success: false, error: 'Not authorized.' } as ApiResponse<T>);
  }

  if (parsed) return parsed;
  if (res.status === 403) return { success: false, error: 'Request blocked. Please try again.' } as ApiResponse<T>;
  if (res.status === 404) return { success: false, error: 'Service unavailable. Please try again later.' } as ApiResponse<T>;
  if (res.status >= 500) return { success: false, error: 'Something went wrong on our end. Please try again in a moment.' } as ApiResponse<T>;
  return { success: false, error: 'Unexpected response. Please try again.' } as ApiResponse<T>;
}

export function parseMysqlDate(input: string | Date | null | undefined): Date | null {
  if (!input) return null;
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : input;
  let str = String(input).trim();
  if (!str) return null;
  const hasTz = /(Z|[+-]\d{2}:?\d{2})$/i.test(str);
  if (!str.includes('T')) str = str.replace(' ', 'T');
  if (!hasTz) str += str.includes('T') ? 'Z' : 'T00:00:00Z';
  const d = new Date(str);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function fmtDate(
  input: string | Date | null | undefined,
  opts?: Intl.DateTimeFormatOptions,
): string {
  const d = parseMysqlDate(input);
  if (!d) return '—';
  return opts ? d.toLocaleString(undefined, opts) : d.toLocaleString();
}

export function fmtDateOnly(input: string | Date | null | undefined): string {
  const d = parseMysqlDate(input);
  return d ? d.toLocaleDateString() : '—';
}

type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function fmtRel(input: string | Date | null | undefined, t?: Translate): string {
  const d = parseMysqlDate(input);
  if (!d) return '';
  const diff = Math.max(0, Date.now() - d.getTime()) / 1000;
  if (t) {
    if (diff < 60) return t('notif.justnow');
    if (diff < 3600) return t('notif.minute', { n: Math.floor(diff / 60) });
    if (diff < 86400) return t('notif.hour', { n: Math.floor(diff / 3600) });
    return t('notif.day', { n: Math.floor(diff / 86400) });
  }
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}d ago`;
  return d.toLocaleDateString();
}

export function fmtAmount(value: string | number | null | undefined): string {
  if (value == null || value === '') return '0';
  let s = String(value).trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return s;
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (s === '-0' || s === '') return '0';
  return s.replace(/^(-?)0+(?=\d)/, '$1');
}
export const formatAmount = fmtAmount;
export const fmtAmt = fmtAmount;

export function shorten(value: string | null | undefined, head = 8, tail = 6): string {
  if (!value) return '';
  return value.length <= head + tail + 2 ? value : `${value.slice(0, head)}…${value.slice(-tail)}`;
}

const LEGACY_ROUTES: Record<string, string> = {
  'index.html': '/', 'index': '/',
  'login.html': '/login', 'dashboard.html': '/dashboard',
  'deal.html': '/deal', 'chat.html': '/chat', 'market.html': '/market',
  'logs.html': '/logs', 'notifications.html': '/notifications',
  'profile.html': '/profile', 'privacy.html': '/privacy', 'terms.html': '/terms',
};

export function normalizeLegacyLink(link: string | null | undefined): string {
  if (!link || link === '#') return '#';
  if (/^(https?:)?\/\//i.test(link) || link.startsWith('mailto:')) return link;
  const [pathPart, ...rest] = link.split(/(?=[?#])/);
  const suffix = rest.join('');
  const base = (pathPart.split('/').pop() || '').toLowerCase();
  if (LEGACY_ROUTES[base]) return LEGACY_ROUTES[base] + suffix;
  if (pathPart.startsWith('/')) return link;
  return `/${pathPart.replace(/^\.\//, '')}${suffix}`;
}
