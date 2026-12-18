'use client';

import { useEffect, useRef, useState } from 'react';
import { apiCall } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { VerifiedTick } from '@/components/common/VerifiedTick';
import { playSound } from '@/lib/sound';

interface StatusRes {
  verified?: boolean; locked_out?: boolean; lockout_message?: string; has_active_token?: boolean;
}

export function VerifyAccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { refresh, setUser, user } = useAuth();
  const { notify } = useNotify();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setCode(''); setError(''); setNote('');
    setTimeout(() => inputRef.current?.focus(), 50);
    let cancelled = false;
    (async () => {
      setChecking(true);
      const status = await apiCall<StatusRes>('verify', { action: 'status' });
      if (cancelled) return;
      setChecking(false);
      if (!status.success) { setError('Could not check verification status.'); return; }
      if (status.verified) {
        onClose();
        notify({ kind: 'ok', title: 'Already verified', body: 'Your account has the gold tick.' });
        refresh();
        return;
      }
      if (status.locked_out) {
        setError(status.lockout_message || 'Your account is locked from verification. Contact support.');
        return;
      }
      if (!status.has_active_token) {
        const req = await apiCall('verify', { action: 'request' });
        if (cancelled) return;
        if (!req.success) {
          setError(req.error || 'Could not request a verification code. Try again.');
          return;
        }
      }
      setNote('✓ Check your Telegram bot for the verification code.');
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  async function redeem() {
    const value = code.trim().toUpperCase();
    if (value.length !== 9) { setError('Code must be exactly 9 characters.'); return; }
    setError(''); setNote('');
    setBusy(true);
    const res = await apiCall('verify', { action: 'redeem', code: value });
    setBusy(false);
    if (!res.success) {
      setError(res.error || 'Verification failed.');
      try { playSound('error'); } catch { /* ignore */ }
      return;
    }
    try { playSound('success'); } catch { /* ignore */ }
    onClose();
    const fresh = await refresh();
    if (!fresh?.verified && user) setUser({ ...user, verified: true });
    notify({ kind: 'ok', title: 'Verified!', body: 'Your account now has the gold tick. 🏆' });
  }

  return (
    <div className="verify-modal" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="verify-modal-card" role="dialog" aria-modal="true" aria-label="Verify your account">
        <div className="verify-modal-icon"><VerifiedTick size={40} /></div>
        <h3>Verify your account</h3>
        <p>Enter the unique 9-character code sent to your Telegram. This proves you control your account and unlocks the gold tick.</p>
        <p className="verify-modal-note">You can use Gorilla MM without verification, but the gold tick builds trust on every deal.</p>
        <div className="field-group">
          <label className="field-lbl" htmlFor="verify-code-input">Enter your verification code</label>
          <input id="verify-code-input" ref={inputRef} className="raw-input mono" type="text"
            value={code} maxLength={9} placeholder="ABC123def" autoComplete="one-time-code"
            style={{ textTransform: 'uppercase', letterSpacing: 2, textAlign: 'center' }}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 9))}
            onKeyDown={(e) => { if (e.key === 'Enter') redeem(); }} />
        </div>
        {note && <p style={{ color: 'var(--green,#2BBF6B)', fontSize: 13 }}>{note}</p>}
        <p className="panel-error">{error}</p>
        <div style={{ padding: 12, background: 'var(--bg-1)', border: '1px solid var(--line)', margin: '12px 0', fontSize: 13, color: 'var(--ink-3)', borderRadius: 0 }}>
          <p style={{ margin: 0 }}>Didn&apos;t receive a code? Check your Telegram bot or request a new one.</p>
        </div>
        <div className="verify-modal-buttons">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-gold" disabled={busy || checking} onClick={redeem}>
            {checking ? 'Checking…' : busy ? 'Verifying…' : 'Verify account'}
          </button>
        </div>
      </div>
    </div>
  );
}
export default VerifyAccountModal;
