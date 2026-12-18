'use client';

import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { apiCall } from '@/lib/api';
import { useNotify } from '@/components/providers/NotifyProvider';

export function RequestMessageModal({ listingId, onClose, onSent }: {
  listingId: string | null; onClose: () => void; onSent: () => void;
}) {
  const { toast } = useNotify();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!listingId) return;
    setMessage('');
    setTimeout(() => ref.current?.focus(), 80);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [listingId, onClose]);

  if (!listingId) return null;

  async function submit() {
    setBusy(true);
    const res = await apiCall('market', {
      action: 'request', public_id: listingId, message: message.trim(),
    });
    setBusy(false);
    if (!res.success) { toast(res.error || 'Failed to send request.', 'err'); return; }
    toast('Request sent! The seller will be notified.', 'ok');
    onClose();
    onSent();
  }

  return (
    <div className="m-overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="m-modal req-msg-modal" role="dialog" aria-modal="true" aria-label="Send deal request">
        <div className="m-modal-head">
          <h3 className="m-modal-title">Send deal request</h3>
          <button type="button" className="m-modal-close" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="m-modal-body">
          <p className="req-msg-body">
            The seller will see your request and message. They can accept you as the buyer to start the escrow deal.
          </p>
          <label className="req-msg-label" htmlFor="reqmsg-text">Message (optional)</label>
          <textarea id="reqmsg-text" ref={ref} className="req-msg-textarea" value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && e.metaKey) submit(); }} />
        </div>
        <div className="m-modal-foot">
          <button type="button" className="btn-outline" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-primary" disabled={busy} onClick={submit}>
            {busy ? 'Sending…' : 'Send request'}
          </button>
        </div>
      </div>
    </div>
  );
}
export default RequestMessageModal;
