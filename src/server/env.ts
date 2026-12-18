// Lazy env access: importing this module never throws (build/tests stay clean).
const WEAK = ['change_me_in_production', 'changeme', 'change_me', 'CHANGE_ME', ''];

export function env(name: string, fallback = ''): string {
  const v = process.env[name];
  return v !== undefined && v !== '' ? v : fallback;
}

export function isDev(): boolean {
  return process.env.GORILLA_DEV === '1';
}

// Required in production; weak placeholders rejected unless GORILLA_DEV=1.
export function requiredEnv(name: string): string {
  const v = process.env[name] ?? '';
  if (isDev()) return v;
  if (v === '' || WEAK.includes(v)) {
    console.error(`[gorilla] CRITICAL: required env var ${name} is not set or is a known-weak placeholder`);
    throw new Error('Server misconfigured. Contact the operator.');
  }
  return v;
}

export function validateEnv(): void {
  requiredEnv('GORILLA_DB_PASS');
  requiredEnv('BOT_SECRET');
  requiredEnv('VERIFY_BOT_SECRET');
}

export function isLocalDevHost(host: string | null | undefined): boolean {
  if (!host) return false;
  let h = host.trim().toLowerCase();
  if (h.startsWith('[')) h = h.slice(1, h.indexOf(']') > 0 ? h.indexOf(']') : undefined);
  else h = h.replace(/:\d+$/, '');
  return (
    ['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(h) ||
    /^192\.168\./.test(h) ||
    /\.local$/.test(h) ||
    /\.test$/.test(h)
  );
}

// Bug 4.2#2: cleanup key is required in prod, dev fallback only with GORILLA_DEV=1.
export function cleanupKey(): string {
  const v = env('CLEANUP_KEY');
  if (v !== '') return v;
  if (isDev()) return 'dev-cleanup-key';
  console.error('[gorilla] CRITICAL: CLEANUP_KEY is not set');
  throw new Error('Server misconfigured. Contact the operator.');
}
