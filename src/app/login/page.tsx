'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send } from 'lucide-react';
import { apiCall, clearToken, getToken, setToken } from '@/lib/api';
import { useI18n } from '@/components/providers/I18nProvider';
import { LanguageMenu } from '@/components/chrome/LanguageMenu';
import { ThemeToggle } from '@/components/chrome/ThemeToggle';

type TgConfig = { configured?: boolean; bot_id?: string | number };
type AuthRes = { token?: string; need_2fa?: boolean };

declare global {
  interface Window {
    Telegram?: { WebApp?: { initData?: string; ready?: () => void; expand?: () => void } };
  }
}

export default function LoginPage() {
  const router = useRouter();
  const { t } = useI18n();
  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [twofa, setTwofa] = useState('');
  const [need2fa, setNeed2fa] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [regEmail, setRegEmail] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPass, setRegPass] = useState('');
  const [regPass2, setRegPass2] = useState('');
  const [regError, setRegError] = useState('');
  const [regBusy, setRegBusy] = useState(false);
  const [tgConfig, setTgConfig] = useState<TgConfig | null>(null);
  const [tgNotice, setTgNotice] = useState(false);
  const twofaRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);

  const finish = useCallback((token?: string) => {
    if (!token || doneRef.current) return;
    doneRef.current = true;
    setToken(token);
    router.replace('/dashboard');
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (getToken()) {
        const res = await apiCall('auth', { action: 'check' });
        if (cancelled) return;
        if (res.success) { router.replace('/dashboard'); return; }
        clearToken();
      }
      const res = await apiCall<TgConfig>('auth', { action: 'tg_status' });
      if (!cancelled && res.success && res.configured && res.bot_id) setTgConfig(res);
    })();
    return () => { cancelled = true; };
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    let tries = 0;
    const attempt = async () => {
      const tg = window.Telegram?.WebApp;
      if (!tg?.initData) {
        if (++tries < 20 && !cancelled) setTimeout(attempt, 250);
        return;
      }
      try { tg.ready?.(); tg.expand?.(); } catch { /* ignore */ }
      const res = await apiCall<AuthRes>('auth', { action: 'telegram_initdata', init_data: tg.initData });
      if (!cancelled && res.success) finish(res.token);
    };
    attempt();
    return () => { cancelled = true; };
  }, [finish]);

  async function doLogin() {
    setLoginError('');
    if (!identifier.trim() || !password) { setLoginError('Enter username/email and password.'); return; }
    setLoginBusy(true);
    const res = await apiCall<AuthRes>('auth', {
      action: 'login', identifier: identifier.trim(), password, twofa_code: twofa.trim(),
    });
    setLoginBusy(false);
    if (!res.success) {
      if (res.need_2fa) {
        setNeed2fa(true);
        setLoginError(res.error || 'Enter your 6-digit code.');
        setTimeout(() => twofaRef.current?.focus(), 50);
        return;
      }
      setLoginError(res.error || 'Login failed.');
      return;
    }
    finish(res.token);
  }

  async function doRegister() {
    setRegError('');
    const email = regEmail.trim();
    const username = regUsername.trim();
    if (!email || !username || !regPass) { setRegError('Fill in all fields.'); return; }
    if (regPass.length < 8) { setRegError('Password must be at least 8 characters.'); return; }
    if (regPass !== regPass2) { setRegError('Passwords do not match.'); return; }
    if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
      setRegError('Username must be 3-24 chars (letters, digits, underscore).');
      return;
    }
    setRegBusy(true);
    const res = await apiCall<AuthRes>('auth', { action: 'register', email, username, password: regPass });
    setRegBusy(false);
    if (!res.success) { setRegError(res.error || 'Registration failed.'); return; }
    finish(res.token);
  }

  function openTelegramOAuth() {
    if (!tgConfig?.bot_id) { setTgNotice(true); return; }
    const origin = window.location.origin;
    if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
      setLoginError('Telegram login requires a public domain. In BotFather, send /setdomain to your bot and enter your server domain. Use email/password login on localhost.');
      return;
    }
    const url = 'https://oauth.telegram.org/auth?bot_id=' + encodeURIComponent(String(tgConfig.bot_id))
      + '&origin=' + encodeURIComponent(origin) + '&embed=0&request_access=write';
    const w = 550; const h = 470;
    const popup = window.open(url, 'gorilla_tg_oauth',
      `width=${w},height=${h},left=${(window.screen.width - w) / 2},top=${(window.screen.height - h) / 2},resizable=yes,scrollbars=yes`);
    if (!popup) { setLoginError('Popup blocked — allow popups for this site to sign in with Telegram.'); return; }
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== 'https://oauth.telegram.org') return;
      let payload: { event?: string; result?: unknown } | null = null;
      try { payload = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data; } catch { payload = null; }
      const result = payload?.event === 'auth_result' ? payload.result : null;
      if (!result) return;
      window.removeEventListener('message', onMessage);
      try { popup.close(); } catch { /* ignore */ }
      apiCall<AuthRes>('auth', { action: 'telegram_login', payload: result }).then((res) => {
        if (res.success) finish(res.token);
        else if (res.error) setLoginError(res.error);
      });
    };
    window.addEventListener('message', onMessage);
  }

  const tgButton = (
    <>
      <div className="auth-divider"><span>{t('auth.divider.or')}</span></div>
      <button className="auth-btn auth-btn--tg" type="button" onClick={openTelegramOAuth}>
        <Send className="auth-btn__icon" size={20} aria-hidden />
        <span>{t('auth.btn.telegram')}</span>
      </button>
    </>
  );

  return (
    <div className="page-auth">
      <LanguageMenu />
      <ThemeToggle standalone />
      <div className="auth-wall">
        <div className="auth-card">
          <div className="auth-3d" aria-hidden="true">
            <div className="auth-3d__glow" />
            <div className="auth-3d__orb">
              <div className="auth-3d__ring auth-3d__ring--x" />
              <div className="auth-3d__ring auth-3d__ring--y" />
              <div className="auth-3d__ring auth-3d__ring--z" />
              <div className="auth-3d__core">
                <img src="/login-orb.png" alt="" />
              </div>
            </div>
          </div>

          <p className="auth-tagline">{t('auth.tagline')}</p>

          <div className="auth-tabs">
            <button type="button" className={`auth-tab${tab === 'login' ? ' active' : ''}`}
              onClick={() => { setTab('login'); setLoginError(''); setRegError(''); }}>{t('auth.tab.signin')}</button>
            <button type="button" className={`auth-tab${tab === 'register' ? ' active' : ''}`}
              onClick={() => { setTab('register'); setLoginError(''); setRegError(''); }}>{t('auth.tab.register')}</button>
          </div>

          {tab === 'login' ? (
            <form className="auth-form active" onSubmit={(e) => { e.preventDefault(); doLogin(); }}>
              <div className="field-group">
                <label className="field-lbl" htmlFor="login-id">{t('auth.label.identifier')}</label>
                <input className="auth-input" id="login-id" type="text" value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={t('auth.ph.identifier')} autoComplete="username" />
              </div>
              <div className="field-group">
                <label className="field-lbl" htmlFor="login-pass">{t('auth.label.password')}</label>
                <input className="auth-input" id="login-pass" type="password" value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('auth.ph.password')} autoComplete="current-password" />
              </div>
              {need2fa && (
                <div className="field-group">
                  <label className="field-lbl" htmlFor="login-2fa">{t('auth.label.twofa')}</label>
                  <input className="auth-input mono" id="login-2fa" ref={twofaRef} type="text" value={twofa}
                    onChange={(e) => setTwofa(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder={t('auth.ph.twofa')} maxLength={6} autoComplete="one-time-code" inputMode="numeric" />
                </div>
              )}
              <p className="auth-error">{loginError}</p>
              <button className="auth-btn" type="submit" disabled={loginBusy}>
                {loginBusy ? 'Signing in…' : t('auth.btn.signin')}
              </button>
              {tgButton}
            </form>
          ) : (
            <form className="auth-form active" onSubmit={(e) => { e.preventDefault(); doRegister(); }}>
              <div className="field-group">
                <label className="field-lbl" htmlFor="reg-email">{t('auth.label.email')}</label>
                <input className="auth-input" id="reg-email" type="email" value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder={t('auth.ph.email')} autoComplete="email" />
              </div>
              <div className="field-group">
                <label className="field-lbl" htmlFor="reg-username">{t('auth.label.username')}</label>
                <input className="auth-input" id="reg-username" type="text" value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  placeholder={t('auth.ph.username')} maxLength={24} autoComplete="username" />
              </div>
              <div className="field-group">
                <label className="field-lbl" htmlFor="reg-pass">{t('auth.label.minpass')}</label>
                <input className="auth-input" id="reg-pass" type="password" value={regPass}
                  onChange={(e) => setRegPass(e.target.value)}
                  placeholder={t('auth.ph.minpass')} autoComplete="new-password" />
              </div>
              <div className="field-group">
                <label className="field-lbl" htmlFor="reg-pass2">{t('auth.label.confirm')}</label>
                <input className="auth-input" id="reg-pass2" type="password" value={regPass2}
                  onChange={(e) => setRegPass2(e.target.value)}
                  placeholder={t('auth.ph.confirm')} autoComplete="new-password" />
              </div>
              <p className="auth-error">{regError}</p>
              <button className="auth-btn" type="submit" disabled={regBusy}>
                {regBusy ? 'Creating…' : t('auth.btn.register')}
              </button>
              {tgButton}
            </form>
          )}

          {tgNotice && <p className="auth-tg-notice">{t('auth.tg.unconfigured')}</p>}
          <p className="auth-footer">{t('auth.footer.terms')}</p>
        </div>
      </div>
    </div>
  );
}
