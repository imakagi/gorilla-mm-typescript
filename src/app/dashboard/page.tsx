'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Handshake } from 'lucide-react';
import { apiCall, getToken } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useNotify } from '@/components/providers/NotifyProvider';
import { useModal } from '@/components/providers/ModalProvider';
import { useLiveDeals } from '@/components/providers/LiveDealsProvider';
import { AppChrome } from '@/components/chrome/AppChrome';
import { DealCard, type DealView } from '@/components/deals/DealCard';
import { NewDealModal } from '@/components/deals/NewDealModal';
import { playSound } from '@/lib/sound';

function dismissedMap(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem('gm_dismissed_deals') || '{}'); } catch { return {}; }
}

export default function DashboardPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const { t } = useI18n();
  const { toast, notify } = useNotify();
  const modal = useModal();
  const { version } = useLiveDeals();
  const [deals, setDeals] = useState<DealView[] | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user) { if (!getToken()) router.replace('/login'); return; }
    if (!user.username) {
      toast('Set a username on your profile first.', 'err');
      const id = setTimeout(() => router.replace('/profile'), 1200);
      return () => clearTimeout(id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, authLoading]);

  const load = useCallback(async () => {
    const res = await apiCall<{ deals?: DealView[] }>('deals', { action: 'list' });
    if (!res.success) { toast(res.error || 'Could not load deals.', 'err'); setDeals([]); return; }
    const dismissed = dismissedMap();
    setDeals((res.deals ?? []).filter((d) => !dismissed[d.public_id]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (user?.username) load(); }, [user?.username, load, version]);

  async function clearArchived() {
    const ok = await modal.confirm({
      title: 'Clear archived deals?',
      body: 'This will hide completed and cancelled deals. (Data remains on the server.)',
      ok: 'Clear', cancel: 'Keep',
    });
    if (!ok) return;
    try { playSound('success'); } catch { /* ignore */ }
    const dismissed = dismissedMap();
    const res = await apiCall<{ deals?: DealView[] }>('deals', { action: 'list' });
    (res.deals ?? []).forEach((d) => {
      if (d.status === 'completed' || d.status === 'cancelled') dismissed[d.public_id] = true;
    });
    localStorage.setItem('gm_dismissed_deals', JSON.stringify(dismissed));
    await load();
    notify({ kind: 'ok', title: 'Cleared', body: 'Archived deals hidden.' });
  }

  return (
    <AppChrome active="deals">
      <div className="page-header">
        <div>
          <h1 className="page-title">{t('deals.title')}</h1>
          <p className="page-sub">{t('deals.sub')}</p>
        </div>
        <div className="dwb dwb--button dwb--fast">
          <button type="button" className="btn-outline dwb__btn"
            style={{ padding: '8px 12px', fontSize: 13, marginRight: 8 }} onClick={clearArchived}>
            {t('deals.btn.clear')}
          </button>
          <button type="button" className="btn-primary dwb__btn" onClick={() => setModalOpen(true)}>
            {t('deals.btn.new')}
          </button>
        </div>
      </div>

      {deals === null ? (
        <div className="deals-empty">
          <div className="chat-loading-spinner" style={{ margin: '0 auto 14px' }} />
          <p>{t('common.loading')}</p>
        </div>
      ) : deals.length === 0 ? (
        <div className="deals-empty">
          <div className="deals-empty-icon"><Handshake size={40} aria-hidden /></div>
          <p>{t('deals.empty.sub')}</p>
          <button type="button" className="btn-primary" onClick={() => setModalOpen(true)}>
            {t('deals.empty.cta')}
          </button>
        </div>
      ) : (
        <div className="deals-list">
          {deals.map((d) => <DealCard key={d.public_id} deal={d} />)}
        </div>
      )}
      <NewDealModal open={modalOpen} onClose={() => setModalOpen(false)} />
    </AppChrome>
  );
}
