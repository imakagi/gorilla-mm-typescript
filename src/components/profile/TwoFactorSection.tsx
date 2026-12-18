'use client';

import { useState } from 'react';
import { apiCall } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { QrCanvas } from '@/components/common/QrCanvas';

export function TwoFactorSection() {
  const { user, setUser } = useAuth();
  const { t } = useI18n();
  const { toast } = useNotify();
  const [setup, setSetup] = useState<{ secret: string; otp_uri: string } | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [code, setCode] = useState('');
  const [disCode, setDisCode] = useState('');
  const [error, setError] = useState('');
  const [disError, setDisError] = useState('');
  const [busy, setBusy] = useState(false);
  const enabled = !!user?.two_fa_enabled;

  async function start() {
    if (enabled) { setDisabling(true); setDisCode(''); setDisError(''); return; }
    const res = await apiCall<{ secret?: string; otp_uri?: string; otpauth_uri?: string }>(
      'auth', { action: 'setup_2fa' },
    );
    if (!res.success) { toast(res.error || 'Could not start 2FA setup.', 'err'); return; }
    setSetup({ secret: res.secret ?? '', otp_uri: res.otp_uri ?? res.otpauth_uri ?? '' });
    setCode(''); setError('');
  }

  async function confirmEnable() {
    setError('');
    if (code.trim().length !== 6) { setError('Enter 6-digit code.'); return; }
    setBusy(true);
    const res = await apiCall('auth', { action: 'enable_2fa', totp_code: code.trim() });
    setBusy(false);
    if (!res.success) { setError(res.error || 'Could not enable 2FA.'); return; }
    setSetup(null);
    if (user) setUser({ ...user, two_fa_enabled: true });
    toast('2FA enabled', 'ok');
  }

  async function confirmDisable() {
    setDisError('');
    setBusy(true);
    const res = await apiCall('auth', { action: 'disable_2fa', totp_code: disCode.trim() });
    setBusy(false);
    if (!res.success) { setDisError(res.error || 'Could not disable 2FA.'); return; }
    setDisabling(false);
    if (user) setUser({ ...user, two_fa_enabled: false });
    toast('2FA disabled', 'ok');
  }

  return (
    <section className="section">
      <h2 className="section-title">{t('profile.section.security')}</h2>
      <div className="security-row">
        <div className="security-info">
          <span className="security-label">{t('profile.twofa.label')}</span>
          <span className={`security-status${enabled ? ' enabled' : ''}`}>
            {enabled ? t('profile.twofa.enabled') : t('profile.twofa.disabled')}
          </span>
        </div>
        <button type="button" className="btn-outline" onClick={start}>
          {enabled ? t('profile.twofa.btn.disable') : t('profile.twofa.btn.enable')}
        </button>
      </div>

      {setup && (
        <div className="twofa-setup">
          <p className="setup-note">Scan this QR code with your authenticator app, then enter the 6-digit code below.</p>
          <div className="qr-container"><QrCanvas value={setup.otp_uri} size={160} /></div>
          <p className="secret-reveal">Secret: <span className="mono">{setup.secret}</span></p>
          <div className="field-group">
            <label className="field-lbl">Verify code</label>
            <input className="raw-input mono" type="text" value={code} maxLength={6}
              placeholder="000000" autoComplete="one-time-code" inputMode="numeric"
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </div>
          <p className="panel-error">{error}</p>
          <button type="button" className="btn-primary full" disabled={busy} onClick={confirmEnable}>
            {busy ? '…' : 'Activate 2FA'}
          </button>
          <button type="button" className="btn-ghost full" onClick={() => setSetup(null)}>Cancel</button>
        </div>
      )}

      {disabling && (
        <div className="twofa-disable">
          <div className="field-group">
            <label className="field-lbl">Enter 2FA code to disable</label>
            <input className="raw-input mono" type="text" value={disCode} maxLength={6}
              placeholder="000000" autoComplete="one-time-code" inputMode="numeric"
              onChange={(e) => setDisCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
          </div>
          <p className="panel-error">{disError}</p>
          <button type="button" className="btn-danger full" disabled={busy} onClick={confirmDisable}>
            {busy ? '…' : 'Disable 2FA'}
          </button>
          <button type="button" className="btn-ghost full" onClick={() => setDisabling(false)}>Cancel</button>
        </div>
      )}
    </section>
  );
}
export default TwoFactorSection;
