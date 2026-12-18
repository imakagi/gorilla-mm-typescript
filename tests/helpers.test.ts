process.env.GORILLA_DEV = '1';
process.env.BOT_SECRET = 'test-bot-secret';
process.env.VERIFY_BOT_SECRET = 'test-verify-secret';

import { describe, it, expect } from 'vitest';

const { tgEscape, maskEmail, ipInCidr, originAllowed } = await import('../src/server/http');
const { rateLimit, resetRateLimits } = await import('../src/server/rateLimit');
const { validateUsername, validateAvatar, normalizeEmergencyTelegram } = await import('../src/server/auth');
const { normalizeListingEnums, seedsRowToPublic } = await import('../src/server/deals');
const { generateVerifyCode, codeFromNonce, lockoutForFailCount } = await import('../src/server/verify');
const { isLocalDevHost, cleanupKey } = await import('../src/server/env');

describe('legacy run.php helpers', () => {
  it('tgEscape', () => {
    expect(tgEscape('<b>&</b>')).toBe('&lt;b&gt;&amp;&lt;/b&gt;');
  });
  it('maskEmail hides user, keeps domain', () => {
    const masked = maskEmail('akito@example.com');
    expect(masked).not.toBe('akito@example.com');
    expect(masked.endsWith('@example.com')).toBe(true);
    expect(masked).toBe('ak***@example.com');
    expect(maskEmail('no-at-sign')).toBe('no-at-sign');
  });
  it('ipInCidr v4', () => {
    expect(ipInCidr('192.168.1.10', '192.168.1.0/24')).toBe(true);
    expect(ipInCidr('192.168.2.10', '192.168.1.0/24')).toBe(false);
    expect(ipInCidr('10.0.0.1', '10.0.0.1')).toBe(true);
    expect(ipInCidr('10.0.0.2', '10.0.0.1')).toBe(false);
  });
  it('ipInCidr v6', () => {
    expect(ipInCidr('2001:db8::1', '2001:db8::/32')).toBe(true);
    expect(ipInCidr('2001:db9::1', '2001:db8::/32')).toBe(false);
    expect(ipInCidr('::1', '::1/128')).toBe(true);
    expect(ipInCidr('192.168.1.1', '2001:db8::/32')).toBe(false);
  });
  it('originAllowed', () => {
    expect(originAllowed('https://gorilla.example', 'gorilla.example')).toBe(true);
    expect(originAllowed('https://evil.example', 'gorilla.example')).toBe(false);
    expect(originAllowed('', 'gorilla.example')).toBe(false);
    expect(originAllowed('https://gorilla.example:8443', 'gorilla.example:8443')).toBe(true);
  });
});

describe('rateLimit sliding window', () => {
  it('allows up to max then blocks, recovers after window', () => {
    resetRateLimits();
    const t0 = 1_700_000_000_000;
    expect(rateLimit('b', 2, 60, t0)).toBe(true);
    expect(rateLimit('b', 2, 60, t0 + 1000)).toBe(true);
    expect(rateLimit('b', 2, 60, t0 + 2000)).toBe(false);
    expect(rateLimit('b', 2, 60, t0 + 61_000)).toBe(true);
    expect(rateLimit('other', 2, 60, t0)).toBe(true);
  });
});

describe('auth validators', () => {
  it('validateUsername', () => {
    expect(validateUsername('akito_7')).toBeNull();
    expect(validateUsername('ab')).toMatch(/3-24/);
    expect(validateUsername('bad-name')).toMatch(/3-24/);
    expect(validateUsername('Admin')).toMatch(/reserved/);
  });
  it('validateAvatar', () => {
    const png = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64');
    expect(validateAvatar(png)).toBeNull();
    expect(validateAvatar('data:text/html;base64,PHNjcmlwdD4=')).toMatch(/JPEG, PNG/);
    expect(validateAvatar('not-a-data-url')).toMatch(/JPEG, PNG/);
  });
  it('normalizeEmergencyTelegram', () => {
    expect(normalizeEmergencyTelegram('@akito')).toBe('@akito');
    expect(normalizeEmergencyTelegram('https://t.me/akito')).toBe('@akito');
    expect(normalizeEmergencyTelegram('telegram.me/akito')).toBe('@akito');
    expect(normalizeEmergencyTelegram('  ')).toBeNull();
    expect(() => normalizeEmergencyTelegram('@ab')).toThrow(/4-32/);
    expect(() => normalizeEmergencyTelegram('bad handle!')).toThrow(/4-32/);
  });
});

describe('listing enum normalization (bug 4.2#8)', () => {
  it('market set maps to dashboard-canonical', () => {
    expect(normalizeListingEnums({ category: 'physical', condition: 'like new', delivery_method: 'instant' }))
      .toEqual({ category: 'goods', condition: 'used-likenew', delivery_method: 'digital' });
    expect(normalizeListingEnums({ category: 'digital', condition: 'digital', delivery_method: 'other' }))
      .toEqual({ category: 'digital', condition: 'n/a', delivery_method: 'n/a' });
    expect(normalizeListingEnums({ category: 'crypto', condition: 'used', delivery_method: 'shipping' }))
      .toEqual({ category: 'other', condition: 'used-good', delivery_method: 'shipping' });
    expect(normalizeListingEnums({ category: 'services', condition: 'new', delivery_method: 'pickup' }))
      .toEqual({ category: 'services', condition: 'new', delivery_method: 'pickup' });
  });
  it('dashboard set passes through', () => {
    expect(normalizeListingEnums({ category: 'account', condition: 'used-fair', delivery_method: 'inperson' }))
      .toEqual({ category: 'account', condition: 'used-fair', delivery_method: 'inperson' });
    expect(normalizeListingEnums({ category: 'code', condition: 'n/a', delivery_method: 'n/a' }))
      .toEqual({ category: 'code', condition: 'n/a', delivery_method: 'n/a' });
  });
  it('unknown values become null, condition_val alias works', () => {
    expect(normalizeListingEnums({ category: 'bogus', condition_val: 'used-good', delivery_method: '' }))
      .toEqual({ category: null, condition: 'used-good', delivery_method: null });
  });
});

describe('seeds public shape never leaks pre-reveal', () => {
  const row = {
    server_seed: 'a'.repeat(64),
    server_seed_hash: 'b'.repeat(64),
    client_seed_initiator: null,
    client_seed_counter: null,
    terms_hash: 'c'.repeat(64),
    combined_fingerprint: null,
    is_revealed: 0,
    revealed_at: null,
    created_at: '2026-12-18 10:00:00',
  };
  it('hides server_seed until revealed', () => {
    expect(seedsRowToPublic(row)?.server_seed).toBeNull();
    expect(seedsRowToPublic({ ...row, is_revealed: 1 })?.server_seed).toBe('a'.repeat(64));
    expect(seedsRowToPublic(null)).toBeNull();
  });
});

describe('verify code + lockouts', () => {
  it('9-char uppercase hex code derived from nonce', () => {
    const gen = generateVerifyCode('test-verify-secret');
    expect(gen.code).toMatch(/^[A-F0-9]{9}$/);
    expect(gen.nonce).toMatch(/^[a-f0-9]{32}$/);
    expect(codeFromNonce(gen.nonce, 'test-verify-secret')).toBe(gen.code);
    expect(gen.codeHash).toMatch(/^[a-f0-9]{64}$/);
  });
  it('lockout thresholds 3->2d, 6->3d, 9+ permanent', () => {
    expect(lockoutForFailCount(2)).toBeNull();
    expect(lockoutForFailCount(3)).toMatchObject({ permanent: false, days: 2 });
    expect(lockoutForFailCount(6)).toMatchObject({ permanent: false, days: 3 });
    expect(lockoutForFailCount(9)).toMatchObject({ permanent: true, days: null });
    expect(lockoutForFailCount(12)).toMatchObject({ permanent: true });
  });
});

describe('env helpers', () => {
  it('isLocalDevHost', () => {
    expect(isLocalDevHost('localhost:3000')).toBe(true);
    expect(isLocalDevHost('127.0.0.1')).toBe(true);
    expect(isLocalDevHost('192.168.1.5:3000')).toBe(true);
    expect(isLocalDevHost('gorilla.local')).toBe(true);
    expect(isLocalDevHost('gorilla.example')).toBe(false);
    expect(isLocalDevHost(null)).toBe(false);
  });
  it('cleanupKey dev fallback (bug 4.2#2)', () => {
    delete process.env.CLEANUP_KEY;
    expect(cleanupKey()).toBe('dev-cleanup-key');
    process.env.CLEANUP_KEY = 'real-key';
    expect(cleanupKey()).toBe('real-key');
    delete process.env.CLEANUP_KEY;
  });
});
