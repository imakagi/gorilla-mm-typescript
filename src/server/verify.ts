import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { queryOne, type Row } from './db';
import { requiredEnv } from './env';

export function codeFromNonce(nonce: string, secret: string): string {
  return createHmac('sha256', secret).update(nonce).digest('hex').slice(0, 9).toUpperCase();
}

// 9-char code = first 9 hex of HMAC-SHA256(nonce, VERIFY_BOT_SECRET), uppercased.
export function generateVerifyCode(secret = requiredEnv('VERIFY_BOT_SECRET')): {
  nonce: string;
  code: string;
  hmac: string;
  codeHash: string;
} {
  const nonce = randomBytes(16).toString('hex');
  const hmac = createHmac('sha256', secret).update(nonce).digest('hex');
  const code = hmac.slice(0, 9).toUpperCase();
  return { nonce, code, hmac, codeHash: createHash('sha256').update(code).digest('hex') };
}

export function verifyBotSignature(
  rawBody: string,
  signature: string | null | undefined,
  secret = requiredEnv('BOT_SECRET'),
): boolean {
  if (!signature) return false;
  const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function getLockout(userId: number): Promise<Row | null> {
  const row = await queryOne(
    'SELECT * FROM verification_lockouts WHERE user_id = ? ORDER BY id DESC LIMIT 1',
    [userId],
  );
  if (!row) return null;
  if (Number(row.is_permanent) === 1) return row;
  if (row.expires_at && Date.parse(String(row.expires_at).replace(' ', 'T') + 'Z') > Date.now()) return row;
  return null;
}

export function lockoutMessage(row: Row): string {
  if (Number(row.is_permanent) === 1) {
    return 'Your account is permanently locked from verification. Contact support.';
  }
  const until = String(row.expires_at).slice(0, 16);
  return `Too many failed attempts. Locked until ${until} UTC.`;
}

export interface LockoutSpec {
  permanent: boolean;
  days: number | null;
  reason: string;
  error: string;
}

// Progressive: 3 fails -> 2d, 6 -> 3d, 9+ -> permanent.
export function lockoutForFailCount(failCount: number): LockoutSpec | null {
  if (failCount >= 9) {
    return { permanent: true, days: null, reason: '9+ failed attempts', error: 'Account permanently locked. Contact support.' };
  }
  if (failCount >= 6) {
    return { permanent: false, days: 3, reason: '6+ failed attempts', error: 'Too many wrong codes. Locked for 3 days.' };
  }
  if (failCount >= 3) {
    return { permanent: false, days: 2, reason: '3+ failed attempts', error: 'Too many wrong codes. Locked for 2 days.' };
  }
  return null;
}
