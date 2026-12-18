import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { hash, verify, type Algorithm } from '@node-rs/argon2';
import { execute, queryOne, type Db, type Row } from './db';
import { HttpError, s, tgEscape, maskEmail } from './http';
import { telegramNotify } from './telegram';

// PHP PASSWORD_ARGON2ID defaults; verify() accepts existing PHP $argon2id$ hashes.
export async function hashPassword(password: string): Promise<string> {
  return hash(password, {
    algorithm: 2 as Algorithm, // Argon2id (ambient const enum, value inlined)
    memoryCost: 65536,
    timeCost: 4,
    parallelism: 1,
  });
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!stored) return false;
  try {
    return await verify(stored, password);
  } catch {
    return false;
  }
}

export function validateUsername(u: string): string | null {
  const name = u.trim();
  if (!/^[A-Za-z0-9_]{3,24}$/.test(name)) {
    return 'Username must be 3-24 chars (letters, digits, underscore).';
  }
  const reserved = ['admin', 'root', 'system', 'twee', 'gorilla', 'gorillamm', 'support', 'help', 'official'];
  if (reserved.includes(name.toLowerCase())) return 'That username is reserved.';
  return null;
}

export async function usernameTaken(u: string, excludeId?: number | null, conn?: Db): Promise<boolean> {
  const row = excludeId
    ? await queryOne('SELECT id FROM users WHERE LOWER(username) = LOWER(?) AND id != ?', [u, excludeId], conn)
    : await queryOne('SELECT id FROM users WHERE LOWER(username) = LOWER(?)', [u], conn);
  return !!row;
}

export function mysqlDatetime(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export async function createSession(userId: number, conn?: Db): Promise<string> {
  const token = randomBytes(64).toString('hex'); // 128 hex chars
  const expires = mysqlDatetime(new Date(Date.now() + 30 * 24 * 3600 * 1000));
  await execute('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)', [token, userId, expires], conn);
  return token;
}

export async function getUserFromToken(token: string, conn?: Db): Promise<Row | null> {
  if (!token) return null;
  return queryOne(
    `SELECT u.* FROM users u JOIN sessions s ON s.user_id = u.id
     WHERE s.id = ? AND s.expires_at > NOW()`,
    [token],
    conn,
  );
}

// Legacy require_user(): exact messages/statuses.
export async function requireUser(token: string): Promise<Row> {
  if (!token || token.length < 32) throw new HttpError('Not authenticated.', 401);
  let user: Row | null;
  try {
    user = await getUserFromToken(token);
  } catch (e) {
    console.error('[gorilla] require_user db error:', (e as Error).message);
    throw new HttpError('Service unavailable. Please try again.', 503);
  }
  if (!user) throw new HttpError('Session expired.', 401);
  return user;
}

export function validateAvatar(dataUrl: string): string | null {
  const m = dataUrl.match(/^data:image\/(jpe?g|png|webp|gif)(;[^;,]+)*;base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return 'Avatar must be a JPEG, PNG, WebP or GIF image.';
  const b64 = m[3].replace(/\s+/g, '');
  if (b64.length % 4 === 1) return 'Avatar image could not be decoded.';
  const bin = Buffer.from(b64, 'base64');
  if (bin.length === 0 && b64.length > 0) return 'Avatar image could not be decoded.';
  if (bin.length > 1572864) return 'Avatar too large. Please choose a smaller image.';
  return null;
}

// Returns canonical '@handle', null for empty; throws legacy 400 on invalid.
export function normalizeEmergencyTelegram(input: string): string | null {
  let cleaned = input.trim();
  if (cleaned === '') return null;
  cleaned = cleaned.replace(/^(https?:\/\/)?(t\.me\/|telegram\.me\/)/i, '');
  cleaned = cleaned.replace(/^@+/, '');
  if (!/^[A-Za-z0-9_]{4,32}$/.test(cleaned)) {
    throw new HttpError(
      'Emergency Telegram handle must be 4-32 chars (letters, digits, underscores). Examples: @yourname, t.me/yourname.',
      400,
    );
  }
  return '@' + cleaned;
}

export function generateTotpSecret(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let secret = '';
  for (let i = 0; i < 16; i++) secret += chars[randomInt(0, 32)];
  return secret;
}

function base32Decode(secret: string): Buffer {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let buffer = 0;
  let bufferLength = 0;
  const out: number[] = [];
  for (const char of secret.toUpperCase()) {
    const pos = chars.indexOf(char);
    if (pos < 0) continue;
    buffer = (buffer << 5) | pos;
    bufferLength += 5;
    if (bufferLength >= 8) {
      bufferLength -= 8;
      out.push((buffer >> bufferLength) & 0xff);
    }
  }
  return Buffer.from(out);
}

export function totpCode(secret: string, timeSec: number): string {
  const counter = Math.floor(timeSec / 30);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const offset = digest[19] & 0x0f;
  const otp =
    (((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff)) % 1000000;
  return String(otp).padStart(6, '0');
}

export function verifyTotp(secret: string, code: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  if (!secret || !code) return false;
  for (let i = -1; i <= 1; i++) {
    if (totpCode(secret, nowSec + i * 30) === code) return true;
  }
  return false;
}

function phpUrlencode(v: string): string {
  return encodeURIComponent(v).replace(/%20/g, '+').replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

export function totpUri(secret: string, label: string): string {
  const encodedLabel = phpUrlencode('GorillaMM:' + label);
  const issuer = phpUrlencode('Gorilla MM');
  return `otpauth://totp/${encodedLabel}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

function timingSafeHexEqual(expectedHex: string, given: string): boolean {
  const a = Buffer.from(expectedHex.toLowerCase());
  const b = Buffer.from(given.toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

// Login Widget: secret = sha256(botToken) raw bytes.
export function verifyTgLoginWidget(payload: Record<string, unknown>, botToken: string): boolean {
  const given = s(payload.hash);
  if (given.length !== 64 || !/^[a-fA-F0-9]+$/.test(given)) return false;
  const lines: string[] = [];
  for (const k of Object.keys(payload).filter((k) => k !== 'hash').sort()) {
    const v = payload[k];
    if (v === null || typeof v === 'object') return false;
    lines.push(`${k}=${typeof v === 'boolean' ? (v ? '1' : '') : String(v)}`);
  }
  const secret = createHash('sha256').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(lines.join('\n')).digest('hex');
  return timingSafeHexEqual(expected, given);
}

// Mini App initData: secret = HMAC(key 'WebAppData', data botToken). Do not swap.
export function parseAndVerifyTgInitData(initData: string, botToken: string): Record<string, string> | null {
  const parsed: Record<string, string> = {};
  for (const pair of initData.split('&')) {
    if (pair === '') continue;
    const eq = pair.indexOf('=');
    if (eq < 0) return null;
    try {
      const k = decodeURIComponent(pair.slice(0, eq).replace(/\+/g, ' '));
      const v = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
      parsed[k] = v;
    } catch {
      return null;
    }
  }
  const given = parsed.hash ?? '';
  if (given.length !== 64 || !/^[a-fA-F0-9]+$/.test(given)) return null;
  const lines = Object.keys(parsed)
    .filter((k) => k !== 'hash')
    .sort()
    .map((k) => `${k}=${parsed[k]}`);
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expected = createHmac('sha256', secret).update(lines.join('\n')).digest('hex');
  if (!timingSafeHexEqual(expected, given)) return null;
  return parsed;
}

export function publicUser(u: Row): Record<string, unknown> {
  return {
    id: Number(u.id),
    email: u.email,
    username: u.username,
    avatar: u.avatar,
    verified: !!u.verified,
    two_fa_enabled: !!u.two_fa_enabled,
    created_at: u.created_at,
    last_login: u.last_login,
    emergency_telegram: u.emergency_telegram ?? null,
    telegram_id: u.telegram_id !== null && u.telegram_id !== undefined ? Number(u.telegram_id) : null,
    telegram_username: u.telegram_username ?? null,
  };
}

export async function syncChatNickname(userId: number, username: string): Promise<void> {
  try {
    await execute('UPDATE user_keys SET nickname = ? WHERE user_id = ?', [username, userId]);
  } catch { /* legacy swallowed */ }
}

export interface TgIdentity {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  photo_url?: string;
}

// Match by telegram_id, else bind by username, else auto-create. Legacy parity.
export async function telegramAuthenticate(tg: TgIdentity): Promise<Record<string, unknown>> {
  const tgId = Number(tg.id ?? 0);
  const tgUsername = s(tg.username).trim();
  const tgPhoto = s(tg.photo_url).trim();
  if (!tgId || tgId <= 0) throw new HttpError('Telegram payload missing id.', 400);

  let user = await queryOne('SELECT * FROM users WHERE telegram_id = ?', [tgId]);

  if (!user && tgUsername !== '') {
    const candidate = await queryOne(
      'SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND telegram_id IS NULL',
      [tgUsername],
    );
    if (candidate) {
      await execute('UPDATE users SET telegram_id = ?, telegram_username = ? WHERE id = ?', [
        tgId, tgUsername, Number(candidate.id),
      ]);
      user = await queryOne('SELECT * FROM users WHERE id = ?', [Number(candidate.id)]);
    }
  }

  if (!user) {
    let desired = (tgUsername !== '' ? tgUsername : `tg_${tgId}`)
      .replace(/[^A-Za-z0-9_]/g, '_')
      .slice(0, 24);
    if (desired.length < 3) desired = `tg_${tgId}`;
    let finalUsername = desired;
    let i = 2;
    while (await usernameTaken(finalUsername)) {
      const suffix = `_${i}`;
      finalUsername = desired.slice(0, 24 - suffix.length) + suffix;
      i++;
      if (i > 100) {
        finalUsername = `tg_${tgId}_${randomInt(1000, 9999)}`;
        break;
      }
    }
    const email = `tg${tgId}@telegram.invalid`;
    const hash = await hashPassword(randomBytes(32).toString('hex'));
    let userId: number;
    try {
      const res = await execute(
        `INSERT INTO users (email, username, password_hash, telegram_id, telegram_username, avatar)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [email, finalUsername, hash, tgId, tgUsername !== '' ? tgUsername : null, tgPhoto !== '' ? tgPhoto : null],
      );
      userId = res.insertId;
    } catch (e) {
      console.error('[gorilla] tg insert:', (e as Error).message);
      throw new HttpError('Could not create your account.', 503);
    }
    await telegramNotify(
      userId,
      'login',
      `🆕 <b>New Gorilla MM account (Telegram)</b>\n` +
        `User: ${tgEscape(finalUsername)}\n` +
        `TG: ${tgEscape(tgUsername !== '' ? '@' + tgUsername : '(no @)')} · id <code>${tgId}</code>\n` +
        `When: ${mysqlDatetime(new Date())} UTC`,
    );
    user = await queryOne('SELECT * FROM users WHERE id = ?', [userId]);
  } else if (tgUsername !== '' && tgUsername !== (user.telegram_username ?? '')) {
    await execute('UPDATE users SET telegram_username = ? WHERE id = ?', [tgUsername, Number(user.id)]);
    user.telegram_username = tgUsername;
  }

  if (!user) throw new HttpError('Could not create your account.', 503);
  let token: string;
  try {
    await execute('UPDATE users SET last_login = NOW() WHERE id = ?', [Number(user.id)]);
    token = await createSession(Number(user.id));
  } catch (e) {
    console.error('[gorilla] tg session:', (e as Error).message);
    throw new HttpError('Could not start your session.', 503);
  }
  return {
    token,
    email: user.email,
    username: user.username,
    avatar: user.avatar,
    verified: !!user.verified,
    two_fa_enabled: !!user.two_fa_enabled,
    via: 'telegram',
  };
}

export { maskEmail };
