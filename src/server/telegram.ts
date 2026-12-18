import { execute, queryOne, type Db } from './db';
import { env } from './env';

export async function logNotification(
  userId: number,
  kind: string,
  status: 'sent' | 'failed' | 'skipped',
  detail: string | null,
  conn?: Db,
): Promise<void> {
  try {
    await execute(
      'INSERT INTO notification_log (user_id, kind, status, detail) VALUES (?, ?, ?, ?)',
      [userId, kind, status, detail],
      conn,
    );
  } catch { /* logging must never break the caller */ }
}

export async function telegramSendRaw(
  userId: number,
  kind: string,
  token: string,
  chatId: string,
  text: string,
): Promise<boolean> {
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: 'true',
      }),
      signal: AbortSignal.timeout(6000),
    });
    const data: any = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) {
      const detail = data?.description ?? `HTTP ${resp.status}`;
      await logNotification(userId, kind, 'failed', String(detail).slice(0, 200));
      return false;
    }
    await logNotification(userId, kind, 'sent', null);
    return true;
  } catch (e) {
    await logNotification(userId, kind, 'failed', (e as Error).message.slice(0, 200));
    return false;
  }
}

export async function telegramNotify(userId: number, kind: string, text: string): Promise<boolean> {
  try {
    const cfg = await queryOne('SELECT * FROM telegram_settings WHERE user_id = ?', [userId]);
    let token: string | null = null;
    let chatId: string | null = null;

    if (cfg && cfg.enabled) {
      const col =
        kind === 'login' ? 'notify_login'
        : kind === 'handle' || kind === 'deal' ? 'notify_handle'
        : kind === 'chat' ? 'notify_chat'
        : null;
      if (col !== null && !cfg[col]) {
        await logNotification(userId, kind, 'skipped', 'event toggle off');
        return false;
      }
      token = cfg.bot_token;
      chatId = cfg.chat_id;
    }

    if (!token || !chatId) {
      const globalToken = env('GORILLA_TELEGRAM_BOT_TOKEN');
      const globalChat = env('GORILLA_TELEGRAM_CHAT_ID');
      if (globalToken && globalChat) {
        token = globalToken;
        chatId = globalChat;
      } else {
        await logNotification(userId, kind, 'skipped', 'no bot configured');
        return false;
      }
    }
    return await telegramSendRaw(userId, kind, token, chatId, text);
  } catch (e) {
    console.error('[gorilla] telegram_notify suppressed:', (e as Error).message);
    return false;
  }
}
