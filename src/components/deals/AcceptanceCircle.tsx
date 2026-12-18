'use client';

import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { UserCard } from '@/shared/types';
import { UserAvatar } from '@/components/common/UserAvatar';
import { playSound } from '@/lib/sound';

export interface AcceptanceCircleProps {
  open: boolean;
  onDone?: () => void;
  me?: Partial<UserCard> | null;
  them?: Partial<UserCard> | null;
  dealPublicId?: string;
}

export function AcceptanceCircle({ open, onDone, me, them, dealPublicId }: AcceptanceCircleProps) {
  const [visible, setVisible] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    if (!open) { setVisible(false); setLeaving(false); return; }
    setVisible(true);
    setLeaving(false);
    try { playSound('commence'); } catch { /* ignore */ }
    const fade = setTimeout(() => setLeaving(true), 6000);
    const done = setTimeout(() => { setVisible(false); onDone?.(); }, 6360);
    return () => { clearTimeout(fade); clearTimeout(done); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || !visible) return null;

  const dismiss = () => { setLeaving(true); setTimeout(() => { setVisible(false); onDone?.(); }, 360); };
  const circle = 230;

  return (
    <div
      id="gm-accept-overlay" role="dialog" aria-label="Deal commenced" onClick={dismiss}
      style={{
        position: 'fixed', inset: 0, zIndex: 99999, display: 'flex', alignItems: 'center',
        justifyContent: 'center', background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)', opacity: leaving ? 0 : 1,
        transition: 'opacity 320ms ease', padding: 24,
      }}
    >
      <style>{'@keyframes gmAcceptPulse{0%{transform:scale(0.94);opacity:0.45}50%{transform:scale(1.04);opacity:0.85}100%{transform:scale(0.94);opacity:0.45}}'}</style>
      <div style={{
        background: 'var(--card, #1C1C20)', border: '1px solid var(--line, rgba(255,255,255,0.08))',
        borderRadius: 24, padding: '36px 28px 30px', maxWidth: 420, width: '100%',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18,
        boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
        transform: leaving ? 'scale(0.96)' : 'scale(1)',
        transition: 'transform 380ms cubic-bezier(0.2, 0.8, 0.2, 1.05)',
      }}>
        <div style={{ position: 'relative', width: circle, height: circle, flexShrink: 0 }}>
          <svg width={circle} height={circle} viewBox={`0 0 ${circle} ${circle}`}
            style={{ position: 'absolute', inset: 0, animation: 'gmAcceptPulse 2.4s ease-in-out infinite' }}>
            <circle cx={circle / 2} cy={circle / 2} r={circle / 2 - 4} fill="none"
              stroke="var(--blue, #3B9EFF)" strokeWidth="2" opacity="0.55" />
          </svg>
          <svg width={circle} height={circle} viewBox={`0 0 ${circle} ${circle}`}
            style={{ position: 'absolute', inset: 0 }}>
            <circle cx={circle / 2} cy={circle / 2} r={circle / 2 - 14} fill="none"
              stroke="var(--blue, #3B9EFF)" strokeWidth="3" strokeDasharray="6 4" opacity="0.7" />
          </svg>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            {[{ card: me, fallback: 'you' }, { card: them, fallback: 'them' }].map(({ card, fallback }, i) => (
              <div key={fallback} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                {i === 1 && <ArrowRight size={22} style={{ color: 'var(--blue, #3B9EFF)' }} aria-hidden />}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <UserAvatar user={card ?? null} size={86} />
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink, #fff)', maxWidth: 80, textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    @{card?.username || fallback}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div style={{ fontSize: 22, fontWeight: 700, color: 'var(--ink, #fff)', textAlign: 'center', letterSpacing: '-0.01em' }}>
          The deal has commenced
        </div>
        <div style={{ fontSize: 14, color: 'var(--ink-3, #8E8E97)', textAlign: 'center', lineHeight: 1.55, maxWidth: 340 }}>
          Ensure you follow our rules and the rules of <b style={{ color: 'var(--ink-2, #D4D4DA)' }}>Gorilla MM</b> to securely settle this deal.
        </div>
        {dealPublicId && (
          <div style={{ fontSize: 11, color: 'var(--ink-4, #5E5E68)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', letterSpacing: '0.02em' }}>
            {dealPublicId}
          </div>
        )}
      </div>
    </div>
  );
}
export default AcceptanceCircle;
