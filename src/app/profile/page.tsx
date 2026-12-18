'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Camera } from 'lucide-react';
import { apiCall, getToken } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { AppChrome } from '@/components/chrome/AppChrome';
import { UserAvatar } from '@/components/common/UserAvatar';
import { VerifiedTick } from '@/components/common/VerifiedTick';
import { parseDate } from '@/components/deals/DealCard';
import { VerifyAccountModal } from '@/components/profile/VerifyAccountModal';
import { TwoFactorSection } from '@/components/profile/TwoFactorSection';
import { WalletsSection } from '@/components/profile/WalletsSection';
import { EmergencyContactSection } from '@/components/profile/EmergencyContactSection';
import { TelegramBotSection } from '@/components/profile/TelegramBotSection';

async function compressAvatar(file: File, size = 224, quality = 0.82): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const cv = document.createElement('canvas');
    cv.width = size; cv.height = size;
    const ctx = cv.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');
    ctx.fillStyle = '#1C2230';
    ctx.fillRect(0, 0, size, size);
    const scale = Math.max(size / img.width, size / img.height);
    const w = img.width * scale; const h = img.height * scale;
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    let dataUrl = cv.toDataURL('image/jpeg', quality);
    if (dataUrl.length > 220 * 1024) dataUrl = cv.toDataURL('image/jpeg', 0.65);
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function ProfilePage() {
  const router = useRouter();
  const { user, loading, logout, setUser } = useAuth();
  const { t } = useI18n();
  const { toast } = useNotify();
  const [username, setUsername] = useState('');
  const [usernameError, setUsernameError] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const avatarRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!loading && !user && !getToken()) router.replace('/login');
  }, [loading, user, router]);

  if (!user) {
    return (
      <AppChrome active="profile">
        <div className="deals-empty">
          <div className="chat-loading-spinner" style={{ margin: '0 auto 14px' }} />
          <p>{t('common.loading')}</p>
        </div>
      </AppChrome>
    );
  }

  async function saveUsername() {
    setUsernameError('');
    const value = username.trim();
    if (!/^[A-Za-z0-9_]{3,24}$/.test(value)) {
      setUsernameError('Username must be 3-24 chars (letters, digits, underscore).');
      return;
    }
    setSavingName(true);
    const res = await apiCall<{ username?: string }>('auth', {
      action: 'update_profile', username: value,
    });
    setSavingName(false);
    if (!res.success) { setUsernameError(res.error || 'Could not save username.'); return; }
    setUser({ ...user!, username: res.username || value });
    toast('Username saved', 'ok');
  }

  async function changeAvatar(file: File) {
    if (!file.type.startsWith('image/')) { toast('Please choose an image file.', 'err'); return; }
    setAvatarBusy(true);
    let dataUrl: string;
    try {
      dataUrl = await compressAvatar(file);
    } catch {
      setAvatarBusy(false);
      toast('Could not process image. Try another one.', 'err');
      return;
    }
    let res = await apiCall<{ avatar?: string }>('auth', {
      action: 'update_profile', avatar: dataUrl,
    });
    if (!res.success && /too large/i.test(res.error || '')) {
      try {
        dataUrl = await compressAvatar(file, 192, 0.62);
        res = await apiCall<{ avatar?: string }>('auth', {
          action: 'update_profile', avatar: dataUrl,
        });
      } catch { /* keep original error */ }
    }
    setAvatarBusy(false);
    if (!res.success) { toast(res.error || 'Could not save avatar.', 'err'); return; }
    setUser({ ...user!, avatar: res.avatar ?? dataUrl });
    toast('Avatar updated', 'ok');
  }

  const joined = parseDate(user.created_at);
  const lastLogin = parseDate(user.last_login);

  return (
    <AppChrome active="profile">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('profile.title')}</h1>
          <p className="page-sub">{t('profile.sub')}</p>
        </div>
      </div>

      <section className="section">
        <h2 className="section-title">{t('profile.section.account')}</h2>
        <div className="profile-card">
          <div className="profile-avatar-wrap">
            <div className="profile-avatar"><UserAvatar user={user} size={72} /></div>
            <button type="button" className="profile-avatar-edit" title="Change picture"
              disabled={avatarBusy} onClick={() => avatarRef.current?.click()}>
              <Camera size={14} />
            </button>
            <input ref={avatarRef} type="file" accept="image/*" style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) changeAvatar(f);
              }} />
          </div>
          <div className="profile-info">
            <div className="profile-name-row">
              <span className={`profile-username${user.username ? '' : ' placeholder'}`}>
                {user.username || 'no username'}
              </span>
              {user.verified && (
                <span className="verified-tick" title="Verified"><VerifiedTick size={16} /></span>
              )}
            </div>
            <p className="profile-email">{user.email || ''}</p>
            <p className="profile-meta">
              Joined {joined ? joined.toLocaleDateString() : '—'}
              {' · '}Last login {lastLogin ? lastLogin.toLocaleString() : '—'}
            </p>
          </div>
        </div>

        {!user.username && (
          <div className="edit-row">
            <div className="field-group" style={{ marginBottom: 10 }}>
              <label className="field-lbl" htmlFor="edit-username-input">
                Set your username <small className="opt-hint">3-24 chars · letters, digits, _</small>
              </label>
              <input id="edit-username-input" className="raw-input" type="text" value={username}
                placeholder="yourname" maxLength={24} autoComplete="off"
                onChange={(e) => setUsername(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') saveUsername(); }} />
            </div>
            <p className="panel-error">{usernameError}</p>
            <button type="button" className="btn-primary full" disabled={savingName} onClick={saveUsername}>
              {savingName ? 'Saving…' : 'Save Username'}
            </button>
          </div>
        )}
      </section>

      <WalletsSection />

      {!user.verified && (
        <section className="section">
          <div className="verify-cta">
            <div className="verify-cta-icon"><VerifiedTick size={16} /></div>
            <div className="verify-cta-text">
              <span className="verify-cta-title">Get the gold tick</span>
              <span className="verify-cta-sub">$50 OG fee · build trust on every deal</span>
            </div>
            <button type="button" className="btn-gold" onClick={() => setVerifyOpen(true)}>Verify</button>
          </div>
        </section>
      )}

      <TwoFactorSection />
      <EmergencyContactSection />
      <TelegramBotSection />

      <section className="section danger-zone">
        <h2 className="section-title">{t('profile.section.actions')}</h2>
        <button type="button" className="btn-danger full"
          onClick={async () => { await logout(); router.replace('/login'); }}>
          {t('profile.btn.signout')}
        </button>
      </section>

      <VerifyAccountModal open={verifyOpen} onClose={() => setVerifyOpen(false)} />
    </AppChrome>
  );
}
