'use client';

import { useEffect, useState } from 'react';
import { apiCall } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useNotify } from '@/components/providers/NotifyProvider';

export function EmergencyContactSection() {
  const { user, setUser } = useAuth();
  const { t } = useI18n();
  const { toast } = useNotify();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!touched && user?.emergency_telegram) setValue(user.emergency_telegram);
  }, [user?.emergency_telegram, touched]);

  async function save(raw: string) {
    setError('');
    setBusy(true);
    const res = await apiCall<{ emergency_telegram?: string | null }>('auth', {
      action: 'update_profile', emergency_telegram: raw,
    });
    setBusy(false);
    if (!res.success) { setError(res.error || 'Could not save.'); return; }
    setValue(res.emergency_telegram || '');
    if (user) setUser({ ...user, emergency_telegram: res.emergency_telegram || null });
    toast(raw === '' ? 'Cleared' : 'Saved', 'ok');
  }

  return (
    <section className="section">
      <h2 className="section-title">{t('profile.section.emergency')}</h2>
      <p className="section-sub">{t('profile.emergency.sub')}</p>
      <div className="field-group">
        <label className="field-lbl" htmlFor="emergency-tg-input">{t('profile.emergency.lbl')}</label>
        <input id="emergency-tg-input" className="raw-input mono" type="text" value={value}
          placeholder={t('profile.emergency.ph')} maxLength={64} autoComplete="off" spellCheck={false}
          onChange={(e) => { setTouched(true); setValue(e.target.value); }}
          onKeyDown={(e) => { if (e.key === 'Enter') save(value.trim()); }} />
      </div>
      <p className="panel-error">{error}</p>
      <div className="profile-action-row">
        <button type="button" className="btn-primary" disabled={busy} onClick={() => save(value.trim())}>
          {busy ? t('common.loading') : t('profile.emergency.btn.save')}
        </button>
        <button type="button" className="btn-outline" disabled={busy}
          onClick={() => { setValue(''); save(''); }}>
          {t('profile.emergency.btn.clear')}
        </button>
      </div>
    </section>
  );
}
export default EmergencyContactSection;
