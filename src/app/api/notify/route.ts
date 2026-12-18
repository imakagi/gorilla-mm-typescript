import { execute, queryOne } from '@/server/db';
import { apiHandler, optionsHandler, HttpError, s } from '@/server/http';
import { requireUser, mysqlDatetime } from '@/server/auth';
import { telegramSendRaw } from '@/server/telegram';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const OPTIONS = optionsHandler;

// Bug 4.2#1 fixed: requireUser uses the shared pool.
export const POST = apiHandler(async (_req, body) => {
  const action = s(body.action);
  const token = s(body.token);

  switch (action) {
    case 'get': {
      const user = await requireUser(token);
      const cfg = (await queryOne(
        `SELECT bot_token, chat_id, enabled, notify_login, notify_handle, notify_chat
         FROM telegram_settings WHERE user_id = ?`,
        [Number(user.id)],
      )) ?? {
        bot_token: '', chat_id: '', enabled: 0,
        notify_login: 1, notify_handle: 1, notify_chat: 0,
      };
      const stored = s(cfg.bot_token);
      // Never return the raw token — masked hint only.
      const masked = stored
        ? '•'.repeat(Math.max(0, stored.length - 6)) + stored.slice(-6)
        : '';
      return {
        configured: !!stored,
        bot_token_hint: masked,
        chat_id: cfg.chat_id ?? '',
        enabled: !!cfg.enabled,
        notify_login: !!cfg.notify_login,
        notify_handle: !!cfg.notify_handle,
        notify_chat: !!cfg.notify_chat,
      };
    }

    case 'save': {
      const user = await requireUser(token);
      const botToken = s(body.bot_token).trim();
      const chatId = s(body.chat_id).trim();
      const enabled = body.enabled ? 1 : 0;
      const notifyLogin = body.notify_login ? 1 : 0;
      const notifyHandle = body.notify_handle ? 1 : 0;
      const notifyChat = body.notify_chat ? 1 : 0;

      if (botToken !== '' && !/^\d{6,12}:[A-Za-z0-9_-]{30,}$/.test(botToken)) {
        throw new HttpError('Bot token format looks invalid.', 400);
      }
      if (chatId !== '' && !/^(@[A-Za-z0-9_]{4,32}|-?\d{4,20})$/.test(chatId)) {
        throw new HttpError('Chat ID format looks invalid.', 400);
      }
      const existing = await queryOne(
        'SELECT bot_token FROM telegram_settings WHERE user_id = ?',
        [Number(user.id)],
      );
      const finalToken = botToken !== '' ? botToken : s(existing?.bot_token);
      if (enabled && (!finalToken || !chatId)) {
        throw new HttpError('Bot token and chat ID required to enable notifications.', 400);
      }
      await execute(
        `INSERT INTO telegram_settings
           (user_id, bot_token, chat_id, enabled, notify_login, notify_handle, notify_chat)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           bot_token = VALUES(bot_token),
           chat_id = VALUES(chat_id),
           enabled = VALUES(enabled),
           notify_login = VALUES(notify_login),
           notify_handle = VALUES(notify_handle),
           notify_chat = VALUES(notify_chat)`,
        [Number(user.id), finalToken, chatId, enabled, notifyLogin, notifyHandle, notifyChat],
      );
      return { message: 'Settings saved.' };
    }

    case 'test': {
      const user = await requireUser(token);
      const cfg = await queryOne(
        'SELECT bot_token, chat_id FROM telegram_settings WHERE user_id = ?',
        [Number(user.id)],
      );
      if (!cfg || !cfg.bot_token || !cfg.chat_id) {
        throw new HttpError('Save your bot token and chat ID first.', 400);
      }
      const ok = await telegramSendRaw(
        Number(user.id), 'test', s(cfg.bot_token), s(cfg.chat_id),
        `✅ <b>Gorilla MM test ping</b>\nIf you can read this, your bot is wired up correctly.\n` +
          `Time: ${mysqlDatetime(new Date())} UTC`,
      );
      if (!ok) {
        throw new HttpError(
          'Telegram rejected the test message. Double-check your token, chat ID, and that you started a chat with the bot.',
          502,
        );
      }
      return { message: 'Test message sent.' };
    }

    case 'clear': {
      const user = await requireUser(token);
      await execute('DELETE FROM telegram_settings WHERE user_id = ?', [Number(user.id)]);
      return { message: 'Settings cleared.' };
    }

    default:
      throw new HttpError('Unknown action.', 400);
  }
});
