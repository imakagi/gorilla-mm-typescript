process.env.GORILLA_DEV = '1';

import { describe, it, expect } from 'vitest';

const {
  canonicalTerms, cancelGuard, disputeGuard, dealBuyerId, dealSellerId,
  userCanViewDeal, dealSlug, marketSlug, reqSlug, combinedFingerprint,
} = await import('../src/server/deals');

const deal = {
  id: 7,
  public_id: 'd_0123456789ab',
  initiator_id: 11,
  counter_id: 22,
  role_initiator: 'buyer',
  chain: 'ton',
  asset_symbol: 'GRAM',
  amount: '1.500000000000000000',
  seller_address: 'EQ' + 'A'.repeat(46),
  description: 'Logo pack / delivery',
  deadline_at: null,
  status: 'proposed',
  created_at: '2026-12-18 10:00:00',
  updated_at: '2026-12-18 10:00:00',
};

describe('canonicalTerms exact byte-for-byte shape', () => {
  it('field order and values', () => {
    expect(canonicalTerms(deal)).toBe(
      '{"v":1,"public_id":"d_0123456789ab","initiator_id":11,"counter_id":22,' +
      '"role_initiator":"buyer","chain":"ton","asset_symbol":"GRAM",' +
      '"amount":"1.500000000000000000","seller_address":"EQ' + 'A'.repeat(46) + '",' +
      '"description":"Logo pack / delivery","deadline_at":null,' +
      '"created_at":"2026-12-18 10:00:00"}',
    );
  });
  it('slashes and unicode stay unescaped (JSON_UNESCAPED_* parity)', () => {
    const doc = canonicalTerms({ ...deal, description: 'a/b — café 🔥' });
    expect(doc).toContain('"description":"a/b — café 🔥"');
  });
  it('deadline string passes through, numeric ids coerced', () => {
    const doc = canonicalTerms({
      ...deal, initiator_id: '11', deadline_at: '2026-12-25 00:00:00',
    });
    expect(doc).toContain('"initiator_id":11');
    expect(doc).toContain('"deadline_at":"2026-12-25 00:00:00"');
  });
});

describe('buyer/seller derivation', () => {
  it('role_initiator buyer and seller', () => {
    expect(dealBuyerId(deal)).toBe(11);
    expect(dealSellerId(deal)).toBe(22);
    const flipped = { ...deal, role_initiator: 'seller' };
    expect(dealBuyerId(flipped)).toBe(22);
    expect(dealSellerId(flipped)).toBe(11);
  });
  it('userCanViewDeal parties only', () => {
    expect(userCanViewDeal({ id: 11 }, deal)).toBe(true);
    expect(userCanViewDeal({ id: 22 }, deal)).toBe(true);
    expect(userCanViewDeal({ id: 99 }, deal)).toBe(false);
  });
});

describe('cancelGuard', () => {
  const created = Math.floor(Date.parse('2026-12-18T10:00:00Z') / 1000);
  it('proposed: initiator only', () => {
    expect(cancelGuard(deal, 11, created).ok).toBe(true);
    const denied = cancelGuard(deal, 22, created);
    expect(denied).toMatchObject({ ok: false, status: 403 });
  });
  it('accepted: 24h cooloff returns 423 payload', () => {
    const accepted = { ...deal, status: 'accepted' };
    const locked = cancelGuard(accepted, 22, created + 3600);
    expect(locked.ok).toBe(false);
    if (!locked.ok) {
      expect(locked.status).toBe(423);
      expect(locked.data.code).toBe('cancel_cooloff');
      expect(locked.data.cancel_available_at).toBe('2026-12-19 10:00:00');
      expect(locked.data.seconds_remaining).toBe(86400 - 3600);
    }
    expect(cancelGuard(accepted, 22, created + 86400).ok).toBe(true);
    expect(cancelGuard(accepted, 11, created + 90000).ok).toBe(true);
  });
  it('funded and beyond cannot cancel', () => {
    for (const status of ['funded', 'delivered', 'completed', 'cancelled', 'disputed']) {
      expect(cancelGuard({ ...deal, status }, 11, created + 999999))
        .toMatchObject({ ok: false, status: 409 });
    }
  });
});

describe('disputeGuard', () => {
  const t0 = Math.floor(Date.parse('2026-12-18T10:00:00Z') / 1000);
  it('funded/delivered always disputable', () => {
    expect(disputeGuard({ ...deal, status: 'funded' }, null, t0).ok).toBe(true);
    expect(disputeGuard({ ...deal, status: 'delivered' }, null, t0 + 999999).ok).toBe(true);
  });
  it('completed: 5h window then 410', () => {
    const completed = { ...deal, status: 'completed' };
    expect(disputeGuard(completed, '2026-12-18 10:00:00', t0 + 5 * 3600).ok).toBe(true);
    const closed = disputeGuard(completed, '2026-12-18 10:00:00', t0 + 5 * 3600 + 1);
    expect(closed).toMatchObject({ ok: false, status: 410, data: { code: 'dispute_window_closed' } });
  });
  it('proposed/accepted/cancelled cannot dispute', () => {
    for (const status of ['proposed', 'accepted', 'cancelled', 'disputed', 'resolved']) {
      expect(disputeGuard({ ...deal, status }, null, t0)).toMatchObject({ ok: false, status: 409 });
    }
  });
});

describe('slugs + combined fingerprint', () => {
  it('slug prefixes', () => {
    expect(dealSlug()).toMatch(/^d_[a-f0-9]{12}$/);
    expect(marketSlug()).toMatch(/^mk[a-z0-9]{8}$/);
    expect(reqSlug()).toMatch(/^rq[a-z0-9]{8}$/);
  });
  it('combinedFingerprint needs all four parts', () => {
    const full = {
      server_seed: 's', client_seed_initiator: 'i',
      client_seed_counter: 'c', terms_hash: 't',
    };
    expect(combinedFingerprint(full)).toMatch(/^[a-f0-9]{64}$/);
    expect(combinedFingerprint({ ...full, client_seed_counter: null })).toBeNull();
    expect(combinedFingerprint({ ...full, server_seed: '' })).toBeNull();
  });
});
