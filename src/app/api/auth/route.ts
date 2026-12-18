import { execute, queryOne } from '@/server/db';
import { env } from '@/server/env';
import {
  apiHandler, optionsHandler, HttpError, s, int, byteLen,
  clientIp, tgEscape, maskEmail, jsonErr,
} from '@/server/http';
import { rateLimit } from '@/server/rateLimit';
import {
  hashPassword, verifyPassword, validateUsername, usernameTaken, createSession,
  getUserFromToken, validateAvatar, normalizeEmergencyTelegram, generateTotpSecret,
  verifyTotp, totpUri, verifyTgLoginWidget, parseAndVerifyTgInitData,
  telegramAuthenticate, publicUser, syncChatNickname, mysqlDatetime,
} from '@/server/auth';
import { telegramNotify } from '@/server/telegram';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = optionsHandler;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function authed(token: string) {
  const user = token ? await getUserFromToken(token) : null;
  if (!user) throw new HttpError('Not authenticated.', 401);
  return user;
}

export const POST = apiHandler(async (req, body) => {
  const action = s(body.action);
  const token = s(body.token);

  switch (action) {
    case 'register': {
      const email = s(body.email).trim();
      const username = s(body.username).trim();
      const password = s(body.password);
      if (!rateLimit(`register_ip:${clientIp(req)}`, 5, 3600)) {
        throw new HttpError('Too many sign-ups from your network. Please try again later.', 429);
      }
      if (!EMAIL_RE.test(email)) throw new HttpError('Please enter a valid email address.', 400);
      if (email.length > 190) throw new HttpError('Email is too long.', 400);
      const nameErr = validateUsername(username);
      if (nameErr) throw new HttpError(nameErr, 400);
      if (byteLen(password) < 8) throw new HttpError('Password must be at least 8 characters.', 400);
      if (byteLen(password) > 200) throw new HttpError('Password is too long.', 400);

      let userId: number;
      let session: string;
      try {
        if (await queryOne('SELECT id FROM users WHERE email = ?', [email])) {
          throw new HttpError('Email already registered. Try signing in instead.', 409);
        }
        if (await usernameTaken(username)) {
          throw new HttpError('That username is taken. Please pick another.', 409);
        }
        const hash = await hashPassword(password);
        const res = await execute(
          'INSERT INTO users (email, username, password_hash) VALUES (?, ?, ?)',
          [email, username, hash],
        );
        userId = res.insertId;
        await execute('UPDATE users SET last_login = NOW() WHERE id = ?', [userId]);
        session = await createSession(userId);
      } catch (e) {
        if (e instanceof HttpError) throw e;
        console.error('[gorilla] register:', (e as Error).message);
        throw new HttpError('Could not create your account. Please try again.', 503);
      }
      await telegramNotify(
        userId, 'login',
        `🆕 <b>New Gorilla MM account</b>\nUser: ${tgEscape(username)}\n` +
          `Email: ${tgEscape(maskEmail(email))}\nWhen: ${mysqlDatetime(new Date())} UTC`,
      );
      return { token: session, email, username, avatar: null, verified: false };
    }

    case 'login': {
      const identifier = s(body.identifier ?? body.email).trim();
      const password = s(body.password);
      const totpCode = body.totp_code ?? body.twofa_code ?? null;
      if (identifier === '' || password === '') {
        throw new HttpError('Enter your username or email and password.', 400);
      }
      const ip = clientIp(req);
      if (!rateLimit(`login_id:${identifier.toLowerCase()}`, 8, 600)) {
        throw new HttpError('Too many attempts. Please wait a few minutes and try again.', 429);
      }
      if (!rateLimit(`login_ip:${ip}`, 20, 600)) {
        throw new HttpError('Too many attempts from your network. Please wait a few minutes.', 429);
      }
      let user;
      try {
        user = EMAIL_RE.test(identifier)
          ? await queryOne('SELECT * FROM users WHERE email = ?', [identifier])
          : await queryOne('SELECT * FROM users WHERE LOWER(username) = LOWER(?)', [identifier]);
      } catch (e) {
        console.error('[gorilla] login query:', (e as Error).message);
        throw new HttpError('Service unavailable. Please try again.', 503);
      }
      if (!user || !(await verifyPassword(password, s(user.password_hash)))) {
        throw new HttpError('Invalid username or password.', 401);
      }
      if (user.two_fa_enabled) {
        if (!totpCode) {
          throw new HttpError('Enter your 6-digit code.', 401, { need_2fa: true, requires_2fa: true });
        }
        if (!verifyTotp(s(user.two_fa_secret), s(totpCode))) {
          throw new HttpError('Invalid 2FA code.', 401, { need_2fa: true, requires_2fa: true });
        }
      }
      let session: string;
      try {
        await execute('UPDATE users SET last_login = NOW() WHERE id = ?', [Number(user.id)]);
        session = await createSession(Number(user.id));
      } catch (e) {
        console.error('[gorilla] session create:', (e as Error).message);
        throw new HttpError('Could not start your session. Please try again.', 503);
      }
      const ua = (req.headers.get('user-agent') ?? 'unknown').slice(0, 80);
      await telegramNotify(
        Number(user.id), 'login',
        `🔐 <b>Sign-in</b>\nUser: ${tgEscape(user.username ?? maskEmail(s(user.email)))}\n` +
          `IP: <code>${tgEscape(ip)}</code>\nUA: ${tgEscape(ua)}\nWhen: ${mysqlDatetime(new Date())} UTC`,
      );
      return {
        token: session,
        email: user.email,
        username: user.username,
        avatar: user.avatar,
        verified: !!user.verified,
        two_fa_enabled: !!user.two_fa_enabled,
      };
    }

    case 'logout': {
      if (token) await execute('DELETE FROM sessions WHERE id = ?', [token]);
      return { message: 'Logged out.' };
    }

    case 'check':
    case 'whoami': { // bug 4.2#6: profile.js called whoami
      const user = token ? await getUserFromToken(token) : null;
      if (!user) throw new HttpError('Invalid or expired session.', 401);
      return publicUser(user);
    }

    case 'update_profile': {
      const user = await authed(token);
      const newUsername = body.username !== undefined && body.username !== null ? s(body.username).trim() : null;
      const newAvatar = body.avatar ?? null;
      const hasEmergency = Object.prototype.hasOwnProperty.call(body, 'emergency_telegram');

      const sets: string[] = [];
      const vals: unknown[] = [];
      try {
        if (newUsername !== null && newUsername !== user.username) {
          const err = validateUsername(newUsername);
          if (err) throw new HttpError(err, 400);
          if (await usernameTaken(newUsername, Number(user.id))) {
            throw new HttpError('That username is taken.', 409);
          }
          sets.push('username = ?');
          vals.push(newUsername);
        }
        if (newAvatar !== null) {
          if (newAvatar === '' || newAvatar === false) {
            sets.push('avatar = NULL');
          } else {
            const err = validateAvatar(s(newAvatar));
            if (err) throw new HttpError(err, 400);
            sets.push('avatar = ?');
            vals.push(s(newAvatar));
          }
        }
        if (hasEmergency) {
          const normalized = normalizeEmergencyTelegram(s(body.emergency_telegram));
          if (normalized === null) sets.push('emergency_telegram = NULL');
          else {
            sets.push('emergency_telegram = ?');
            vals.push(normalized);
          }
        }
        if (sets.length === 0) return { message: 'Nothing to update.' };
        vals.push(Number(user.id));
        await execute(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, vals);
        if (newUsername !== null && newUsername !== user.username) {
          await syncChatNickname(Number(user.id), newUsername);
        }
      } catch (e) {
        if (e instanceof HttpError) throw e;
        console.error('[gorilla] update_profile:', (e as Error).message);
        throw new HttpError('Could not update your profile. Please try again.', 503);
      }
      const u = await queryOne('SELECT * FROM users WHERE id = ?', [Number(user.id)]);
      return {
        username: u?.username,
        avatar: u?.avatar,
        verified: !!u?.verified,
        emergency_telegram: u?.emergency_telegram ?? null,
      };
    }

    case 'verify':
      return jsonErr('This endpoint is disabled. Use the verification flow in /api/verify.', 410, {
        redirect: 'verify',
      });

    case 'setup_2fa': {
      const user = await authed(token);
      const secret = generateTotpSecret();
      await execute('UPDATE users SET two_fa_secret = ? WHERE id = ?', [secret, Number(user.id)]);
      return { secret, otp_uri: totpUri(secret, s(user.username || user.email)) };
    }

    case 'enable_2fa': {
      const user = await authed(token);
      if (!user.two_fa_secret) throw new HttpError('Run setup_2fa first.', 400);
      if (!verifyTotp(s(user.two_fa_secret), s(body.totp_code))) {
        throw new HttpError('Invalid code — please try again.', 401);
      }
      await execute('UPDATE users SET two_fa_enabled = 1 WHERE id = ?', [Number(user.id)]);
      return { message: '2FA enabled.' };
    }

    case 'disable_2fa': {
      const user = await authed(token);
      if (user.two_fa_enabled && !verifyTotp(s(user.two_fa_secret), s(body.totp_code))) {
        throw new HttpError('Invalid 2FA code.', 401);
      }
      await execute('UPDATE users SET two_fa_enabled = 0, two_fa_secret = NULL WHERE id = ?', [Number(user.id)]);
      return { message: '2FA disabled.' };
    }

    case 'request_verification':
    case 'verify_code':
    case 'verification_status':
      return jsonErr('This endpoint moved to /api/verify in v6.6.', 410, { redirect: 'verify' });

    case 'tg_status': {
      const botToken = env('GORILLA_TELEGRAM_BOT_TOKEN');
      const colon = botToken.indexOf(':');
      const botId = colon > 0 ? int(botToken.slice(0, colon)) : 0;
      if (!botToken || botId <= 0) return { configured: false, bot_id: null };
      return { configured: true, bot_id: botId };
    }

    case 'telegram_login': {
      const payload = body.payload;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new HttpError('Missing Telegram payload.', 400);
      }
      if (!rateLimit(`tg_login_ip:${clientIp(req)}`, 20, 600)) {
        throw new HttpError('Too many attempts from your network. Please wait a few minutes.', 429);
      }
      const botToken = env('GORILLA_TELEGRAM_BOT_TOKEN');
      if (!botToken) throw new HttpError('Telegram sign-in is not configured.', 503);
      if (!verifyTgLoginWidget(payload, botToken)) {
        throw new HttpError('Telegram signature check failed.', 401);
      }
      const authDate = int(payload.auth_date);
      if (authDate <= 0 || Math.floor(Date.now() / 1000) - authDate > 86400) {
        throw new HttpError('Telegram session expired. Please try again.', 401);
      }
      return telegramAuthenticate({
        id: int(payload.id),
        username: s(payload.username),
        first_name: s(payload.first_name),
        last_name: s(payload.last_name),
        photo_url: s(payload.photo_url),
      });
    }

    case 'telegram_initdata': {
      const initData = s(body.init_data);
      if (initData === '') throw new HttpError('Missing init_data.', 400);
      if (!rateLimit(`tg_init_ip:${clientIp(req)}`, 30, 600)) {
        throw new HttpError('Too many attempts. Please wait a few minutes.', 429);
      }
      const botToken = env('GORILLA_TELEGRAM_BOT_TOKEN');
      if (!botToken) throw new HttpError('Telegram sign-in is not configured.', 503);
      const parsed = parseAndVerifyTgInitData(initData, botToken);
      if (!parsed) throw new HttpError('Telegram signature check failed.', 401);
      const authDate = int(parsed.auth_date);
      if (authDate <= 0 || Math.floor(Date.now() / 1000) - authDate > 86400) {
        throw new HttpError('Telegram session expired. Please reopen the app.', 401);
      }
      let tgUser: any = null;
      try { tgUser = JSON.parse(parsed.user ?? ''); } catch { /* malformed below */ }
      if (!tgUser || typeof tgUser !== 'object' || !tgUser.id) {
        throw new HttpError('Telegram user payload malformed.', 400);
      }
      return telegramAuthenticate({
        id: int(tgUser.id),
        username: s(tgUser.username),
        first_name: s(tgUser.first_name),
        last_name: s(tgUser.last_name),
        photo_url: s(tgUser.photo_url),
      });
    }

    case 'telegram_link': {
      const user = await authed(token);
      const payload = body.payload;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        throw new HttpError('Missing Telegram payload.', 400);
      }
      const botToken = env('GORILLA_TELEGRAM_BOT_TOKEN');
      if (!botToken) throw new HttpError('Telegram linking is not configured.', 503);
      if (!verifyTgLoginWidget(payload, botToken)) {
        throw new HttpError('Telegram signature check failed.', 401);
      }
      const tgId = int(payload.id);
      const tgUsername = s(payload.username).trim();
      if (tgId <= 0) throw new HttpError('Telegram payload missing id.', 400);
      const clash = await queryOne('SELECT id FROM users WHERE telegram_id = ? AND id != ?', [tgId, Number(user.id)]);
      if (clash) throw new HttpError('That Telegram account is already linked to a different user.', 409);
      try {
        await execute('UPDATE users SET telegram_id = ?, telegram_username = ? WHERE id = ?', [
          tgId, tgUsername !== '' ? tgUsername : null, Number(user.id),
        ]);
      } catch (e) {
        console.error('[gorilla] tg link:', (e as Error).message);
        throw new HttpError('Could not link Telegram. Please try again.', 503);
      }
      return { message: 'Telegram linked.', telegram_id: tgId, telegram_username: tgUsername };
    }

    case 'telegram_unlink': {
      const user = await authed(token);
      await execute('UPDATE users SET telegram_id = NULL, telegram_username = NULL WHERE id = ?', [Number(user.id)]);
      return { message: 'Telegram unlinked.' };
    }

    default:
      throw new HttpError('Unknown action.', 400);
  }
});
