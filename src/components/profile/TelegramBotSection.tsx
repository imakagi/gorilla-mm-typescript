'use client';

import { useCallback, useEffect, useState } from 'react';
import { apiCall } from '@/lib/api';
import { useI18n } from '@/components/providers/I18nProvider';
import { useModal } from '@/components/providers/ModalProvider';

interface NotifySettings {
  bot_token_hint?: string; chat_id?: string;
  enabled?: boolean; notify_login?: boolean; notify_handle?: boolean;
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <div className="tg-toggle-row">
      <span>{label}</span>
      <div className={`tg-switch${on ? ' on' : ''}`} role="switch" aria-checked={on}
        aria-label={label} tabIndex={0}
        onClick={() => onChange(!on)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange(!on); } }} />
    </div>
  );
}

export function TelegramBotSection() {
  const { t } = useI18n();
  const modal = useModal();
  const [botToken, setBotToken] = useState('');
  const [hint, setHint] = useState('123456:ABC-DEF...');
  const [chatId, setChatId] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [notifyLogin, setNotifyLogin] = useState(true);
  const [notifyHandle, setNotifyHandle] = useState(true);
  const [msg, setMsg] = useState('');
  const [msgOk, setMsgOk] = useState(false);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    const data = await apiCall<NotifySettings>('notify', { action: 'get' });
    if (!data.success) return;
    setHint(data.bot_token_hint || '123456:ABC-DEF...');
    setBotToken('');
    setChatId(data.chat_id || '');
    setEnabled(!!data.enabled);
    setNotifyLogin(!!data.notify_login);
    setNotifyHandle(!!data.notify_handle);
  }, []);

  useEffect(() => { load(); }, [load]);

  function flash(text: string, ok: boolean, ms: number) {
    setMsg(text); setMsgOk(ok);
    if (ok) setTimeout(() => setMsg(''), ms);
  }

  async function save() {
    setMsg('');
    setBusy('save');
    const data = await apiCall('notify', {
      action: 'save',
      bot_token: botToken.trim(),
      chat_id: chatId.trim(),
      enabled, notify_login: notifyLogin, notify_handle: notifyHandle,
    });
    setBusy('');
    if (!data.success) { flash(data.error || 'Save failed.', false, 0); return; }
    setBotToken('');
    await load();
    flash('Saved.', true, 1800);
  }

  async function test() {
    setMsg('');
    setBusy('test');
    const data = await apiCall('notify', { action: 'test' });
    setBusy('');
    if (!data.success) { flash(data.error || 'Test failed.', false, 0); return; }
    flash('✓ Test sent — check Telegram.', true, 2500);
  }

  async function clear() {
    const ok = await modal.confirm({
      title: 'Clear Telegram bot settings?',
      body: 'Your bot token and chat ID will be removed and notifications turned off.',
      ok: 'Clear', cancel: 'Keep',
    });
    if (!ok) return;
    setBusy('clear');
    const data = await apiCall('notify', { action: 'clear' });
    setBusy('');
    if (!data.success) { flash(data.error || 'Could not clear.', false, 0); return; }
    setBotToken(''); setChatId(''); setEnabled(false);
    await load();
    flash('Cleared.', true, 1800);
  }

  return (
    <section className="section">
      <h2 className="section-title">{t('profile.section.tg')}</h2>
      <div className="tg-section">
        <div className="field-group">
          <label className="field-lbl">Bot Token <small>from @BotFather</small></label>
          <input className="raw-input mono" type="password" value={botToken} placeholder={hint}
            autoComplete="off" onChange={(e) => setBotToken(e.target.value)} />
        </div>
        <div className="field-group">
          <label className="field-lbl">Chat ID <small>numeric or @channel</small></label>
          <input className="raw-input mono" type="text" value={chatId}
            placeholder="123456789 or @yourchannel" autoComplete="off"
            onChange={(e) => setChatId(e.target.value)} />
        </div>
        <Switch label="Enable notifications" on={enabled} onChange={setEnabled} />
        <Switch label="· On sign-in" on={notifyLogin} onChange={setNotifyLogin} />
        <Switch label="· When deal status changes" on={notifyHandle} onChange={setNotifyHandle} />
        <p className="panel-error" style={msgOk ? { color: '#2ecc71' } : undefined}>{msg}</p>
        <div className="profile-action-row">
          <button type="button" className="btn-primary" disabled={!!busy} onClick={save}>Save</button>
          <button type="button" className="btn-outline" disabled={!!busy} onClick={test}>
            {busy === 'test' ? 'Sending…' : 'Send Test'}
          </button>
          <button type="button" className="btn-ghost" disabled={!!busy} onClick={clear}>Clear</button>
        </div>
        <p className="tg-help">
          1. Message <a href="https://t.me/BotFather" target="_blank" rel="noopener">@BotFather</a> and run <code>/newbot</code> to get a token.<br />
          2. Start a chat with your new bot and send any message to it.<br />
          3. Find your chat ID by visiting <a href="https://t.me/userinfobot" target="_blank" rel="noopener">@userinfobot</a>.
        </p>
      </div>
    </section>
  );
}
export default TelegramBotSection;
