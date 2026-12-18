'use client';

import { useEffect, useRef, useState } from 'react';
import { apiCall } from '@/lib/api';
import { useI18n } from '@/components/providers/I18nProvider';
import { useNotify } from '@/components/providers/NotifyProvider';

export function DisputeModal({ open, publicId, mode = 'dispute', onClose, onDone }: {
  open: boolean; publicId: string; mode?: 'dispute' | 'report';
  onClose: () => void; onDone: () => void;
}) {
  const { t } = useI18n();
  const { toast } = useNotify();
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    setReason(''); setError('');
    setTimeout(() => ref.current?.focus(), 80);
  }, [open]);

  if (!open) return null;
  const isReport = mode === 'report';

  async function submit() {
    setError('');
    const r = reason.trim();
    if (r.length < 5) { setError('Tell us briefly what went wrong.'); return; }
    setBusy(true);
    const res = await apiCall<{ code?: string }>('deals', {
      action: 'open_dispute', public_id: publicId, reason: r,
    });
    setBusy(false);
    if (!res.success) {
      if (res.code === 'dispute_window_closed') {
        onClose();
        toast(t('deal.dispute.window.closed'), 'err');
        onDone();
        return;
      }
      setError(res.error || 'Could not open dispute.');
      return;
    }
    onClose();
    toast('Dispute opened', 'ok');
    onDone();
  }

  return (
    <div className="verify-modal" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="verify-modal-card" style={{ maxWidth: 460, alignItems: 'stretch', textAlign: 'left' }}>
        <h3 style={{ textAlign: 'center' }}>{isReport ? 'Report a concern' : t('deal.dispute.modal.title')}</h3>
        <p style={{ textAlign: 'center', maxWidth: 'none' }}>{t('deal.dispute.modal.sub')}</p>
        <div className="field-group">
          <label className="field-lbl">{t('deal.dispute.modal.reason')}</label>
          <textarea ref={ref} className="raw-input" value={reason} maxLength={1000}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('deal.dispute.modal.reason.ph')} />
        </div>
        <p className="panel-error">{error}</p>
        <div className="verify-modal-buttons">
          <button type="button" className="btn-ghost" onClick={onClose}>{t('deal.dispute.modal.cancel')}</button>
          <button type="button" className="btn-danger" disabled={busy} onClick={submit}>
            {isReport ? 'Submit report' : t('deal.dispute.modal.confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
export default DisputeModal;
