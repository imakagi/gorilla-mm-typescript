'use client';

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { apiCall, getToken } from '@/lib/api';
import { playSound } from '@/lib/sound';
import type { Deal, UserCard } from '@/shared/types';
import { AcceptanceCircle } from '@/components/deals/AcceptanceCircle';
import { useAuth } from './AuthProvider';
import { useNotify } from './NotifyProvider';

export interface LiveEvent {
  id: number;
  event_kind: string;
  deal_public?: string;
  [key: string]: unknown;
}

export interface DealChange {
  public_id: string;
  before: Deal | null;
  after: Deal;
}

interface LiveDealsCtx {
  version: number;
  lastEvent: LiveEvent | null;
  deals: Deal[];
  changes: DealChange[];
  refresh: () => void;
}

const Ctx = createContext<LiveDealsCtx>({
  version: 0, lastEvent: null, deals: [], changes: [], refresh: () => {},
});

const POLL_VISIBLE = 3000;
const POLL_HIDDEN = 30000;

function shortDealId(id?: string): string {
  if (!id) return '';
  return id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id;
}

function diffDeals(prev: Deal[], curr: Deal[]): DealChange[] {
  const prevMap = new Map(prev.map((d) => [d.public_id, d]));
  const changes: DealChange[] = [];
  for (const c of curr) {
    const p = prevMap.get(c.public_id);
    if (!p) changes.push({ public_id: c.public_id, before: null, after: c });
    else if (p.status !== c.status || !!p.tx_verified !== !!c.tx_verified) {
      changes.push({ public_id: c.public_id, before: p, after: c });
    }
  }
  return changes;
}

export function LiveDealsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { notify } = useNotify();
  const [version, setVersion] = useState(0);
  const [lastEvent, setLastEvent] = useState<LiveEvent | null>(null);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [changes, setChanges] = useState<DealChange[]>([]);
  const [acceptanceOpen, setAcceptanceOpen] = useState(false);
  const [acceptance, setAcceptance] = useState<{ me: Partial<UserCard> | null; them: Partial<UserCard> | null; dealPublicId?: string }>({ me: null, them: null });

  const stateRef = useRef({
    lastEventId: 0,
    lastHash: null as string | null,
    lastDeals: [] as Deal[],
    seen: new Set<number>(),
    baseline: false,
    inFlight: false,
    timer: null as ReturnType<typeof setTimeout> | null,
    stopped: true,
  });
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const userKey = user ? String(user.id ?? user.email ?? user.username ?? '') : '';

  const reactToEvent = useCallback((ev: LiveEvent) => {
    const ref = shortDealId(ev.deal_public);
    const link = ev.deal_public ? `/deal?id=${encodeURIComponent(ev.deal_public)}` : undefined;
    const show = notifyRef.current;
    switch (ev.event_kind) {
      case 'chat_unlocked':
        show({
          kind: 'ok', title: 'Chat unlocked',
          body: 'Open the deal to message the counterparty.', sound: false, link,
        });
        if (ev.deal_public) {
          void apiCall<{ deal?: { buyer?: UserCard; seller?: UserCard; i_am?: string } }>('deals', {
            action: 'get', public_id: ev.deal_public,
          }).then((res) => {
            const d = res.deal;
            if (res.success && d) {
              const meCard = d.i_am === 'buyer' ? d.buyer : d.seller;
              const themCard = d.i_am === 'buyer' ? d.seller : d.buyer;
              setAcceptance({ me: meCard ?? null, them: themCard ?? null, dealPublicId: ev.deal_public });
            }
          }).catch(() => {}).finally(() => setAcceptanceOpen(true));
        } else {
          setAcceptanceOpen(true);
        }
        break;
      case 'tx_verified':
        show({ kind: 'ok', title: 'Payment verified', body: `On-chain confirmation received for ${ref}`, link });
        break;
      case 'completed':
        show({ kind: 'ok', title: 'Deal completed', body: `${ref} is sealed and settled.`, link });
        break;
      case 'disputed':
        show({ kind: 'err', title: 'Dispute opened', body: `A dispute was filed on ${ref}`, link });
        break;
      case 'cancelled':
        show({ kind: 'warn', title: 'Deal cancelled', body: `${ref} was cancelled.`, link });
        break;
      case 'funded':
        show({ kind: 'info', title: 'Payment reported', body: `Buyer reported a tx hash for ${ref}`, link });
        playSound('received');
        break;
      case 'delivered':
        show({ kind: 'info', title: 'Marked delivered', body: `Seller marked ${ref} delivered.`, link });
        playSound('received');
        break;
      case 'signed':
        show({ kind: 'info', title: 'Counterparty signed', body: `They signed the terms on ${ref}`, link });
        break;
      case 'created':
        show({ kind: 'info', title: 'New deal proposed', body: 'A new deal proposal awaits your review.', link });
        break;
      default:
        break;
    }
  }, []);

  const pollOnce = useCallback(async () => {
    const s = stateRef.current;
    if (s.inFlight || !getToken()) return;
    s.inFlight = true;
    try {
      const res = await apiCall<{
        state_hash?: string; deals?: Deal[]; new_events?: LiveEvent[]; max_event_id?: number;
      }>('deals', { action: 'live_state', since_event_id: s.lastEventId });
      if (!res.success) return;
      const nextDeals = res.deals || [];
      const newEvents = res.new_events || [];
      if (typeof res.max_event_id === 'number' && res.max_event_id > s.lastEventId) {
        s.lastEventId = res.max_event_id;
      }
      if (!s.baseline) {
        s.baseline = true;
        s.lastHash = res.state_hash ?? null;
        s.lastDeals = nextDeals;
        newEvents.forEach((ev) => s.seen.add(ev.id));
        setDeals(nextDeals);
        return;
      }
      const changed = res.state_hash !== s.lastHash;
      const dealChanges = changed ? diffDeals(s.lastDeals, nextDeals) : [];
      let fresh = 0;
      for (const ev of newEvents) {
        if (s.seen.has(ev.id)) continue;
        s.seen.add(ev.id);
        fresh++;
        setLastEvent(ev);
        window.dispatchEvent(new CustomEvent('gm:event', { detail: ev }));
        reactToEvent(ev);
      }
      if (changed || fresh > 0) {
        setDeals(nextDeals);
        setChanges(dealChanges);
        setVersion((v) => v + 1);
        window.dispatchEvent(new CustomEvent('gm:deals-changed', {
          detail: { deals: nextDeals, changes: dealChanges },
        }));
      }
      s.lastHash = res.state_hash ?? null;
      s.lastDeals = nextDeals;
    } finally {
      s.inFlight = false;
    }
  }, [reactToEvent]);

  const schedule = useCallback((delay: number) => {
    const s = stateRef.current;
    if (s.timer) clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      void (async () => {
        await pollOnce();
        if (!stateRef.current.stopped) {
          schedule(document.hidden ? POLL_HIDDEN : POLL_VISIBLE);
        }
      })();
    }, delay);
  }, [pollOnce]);

  const refresh = useCallback(() => {
    if (stateRef.current.stopped) return;
    schedule(0);
  }, [schedule]);

  useEffect(() => {
    const s = stateRef.current;
    s.lastEventId = 0;
    s.lastHash = null;
    s.lastDeals = [];
    s.seen = new Set();
    s.baseline = false;
    if (!userKey) {
      s.stopped = true;
      setDeals([]);
      setChanges([]);
      return;
    }
    s.stopped = false;
    schedule(0);
    const onVisibility = () => {
      if (!document.hidden && !stateRef.current.stopped) schedule(0);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      s.stopped = true;
      if (s.timer) clearTimeout(s.timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [userKey, schedule]);

  const value = useMemo(
    () => ({ version, lastEvent, deals, changes, refresh }),
    [version, lastEvent, deals, changes, refresh],
  );

  return (
    <Ctx.Provider value={value}>
      {children}
      <AcceptanceCircle open={acceptanceOpen} me={acceptance.me} them={acceptance.them} dealPublicId={acceptance.dealPublicId} onDone={() => setAcceptanceOpen(false)} />
    </Ctx.Provider>
  );
}

export function useLiveDeals(): LiveDealsCtx {
  return useContext(Ctx);
}
export default LiveDealsProvider;
