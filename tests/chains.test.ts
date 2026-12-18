process.env.GORILLA_DEV = '1';

import { describe, it, expect } from 'vitest';

const {
  amountsMatch, weiToToken, tonNormalizeAddress, tonAddressesEqual,
  tonDealMemo, tonInMsgComment,
} = await import('../src/server/chains');
const { chainValidateAddress, chainValidateTx } = await import('../src/shared/chains');

describe('legacy run.php chain checks', () => {
  it('amountsMatch exact / short pay', () => {
    expect(amountsMatch('1.5', '1.5', 9)).toBe(true);
    expect(amountsMatch('1.5', '1.4', 9)).toBe(false);
  });
  it('weiToToken', () => {
    expect(weiToToken('1500000000', 9)).toBe('1.5');
    expect(weiToToken('42', 0)).toBe('42');
  });
  it('chainValidateAddress', () => {
    expect(chainValidateAddress('ton', 'UQ' + 'A'.repeat(46))).toBe(true);
    expect(chainValidateAddress('ton', 'not-an-address')).toBe(false);
    expect(chainValidateAddress('nope', 'UQ' + 'A'.repeat(46))).toBe(false);
    expect(chainValidateTx('ton', 'a'.repeat(64))).toBe(true);
    expect(chainValidateTx('ton', 'short')).toBe(false);
  });
});

describe('amountsMatch 0.01% tolerance (BigInt)', () => {
  it('boundary: exactly 0.01% off passes, more fails', () => {
    expect(amountsMatch('10000', '9999', 9)).toBe(true);
    expect(amountsMatch('10000', '9998.999999999', 9)).toBe(false);
    expect(amountsMatch('1', '0.9999', 9)).toBe(true);
    expect(amountsMatch('1', '0.99989', 9)).toBe(false);
  });
  it('handles large/precise amounts without float loss', () => {
    expect(amountsMatch('123456789.123456789', '123456789.123456789', 9)).toBe(true);
    expect(amountsMatch('0.000000001', '0.000000001', 9)).toBe(true);
    expect(amountsMatch('0.000000001', '0.000000002', 9)).toBe(false);
    expect(amountsMatch('0', '0', 9)).toBe(true);
    expect(amountsMatch('0', '1', 9)).toBe(false);
  });
});

describe('weiToToken edges', () => {
  it('pads, trims, signs', () => {
    expect(weiToToken('1', 9)).toBe('0.000000001');
    expect(weiToToken('1000000000', 9)).toBe('1');
    expect(weiToToken('0', 9)).toBe('0');
    expect(weiToToken('-1500000000', 9)).toBe('-1.5');
    expect(weiToToken('0001500000000', 9)).toBe('1.5');
  });
});

function friendlyAddress(tag: number, workchain: number, hashHex: string): string {
  const buf = Buffer.alloc(36);
  buf[0] = tag;
  buf.writeInt8(workchain, 1);
  Buffer.from(hashHex, 'hex').copy(buf, 2);
  return buf.toString('base64url');
}

describe('tonNormalizeAddress', () => {
  const hash = 'ab'.repeat(32);
  it('raw wc:hex lowercases', () => {
    expect(tonNormalizeAddress(`0:${hash.toUpperCase()}`)).toBe(`0:${hash}`);
    expect(tonNormalizeAddress(`-1:${hash}`)).toBe(`-1:${hash}`);
  });
  it('friendly UQ (non-bounceable, wc 0) -> 0:hex', () => {
    const friendly = friendlyAddress(0x51, 0, hash);
    expect(friendly.startsWith('UQ')).toBe(true);
    expect(tonNormalizeAddress(friendly)).toBe(`0:${hash}`);
  });
  it('friendly EQ (bounceable) and masterchain wc -1', () => {
    const eq = friendlyAddress(0x11, 0, hash);
    expect(eq.startsWith('EQ')).toBe(true);
    expect(tonNormalizeAddress(eq)).toBe(`0:${hash}`);
    // Masterchain friendly form starts 'Uf', outside the legacy [EUk0]Q regex,
    // so it is not normalized (legacy parity); raw -1:hex form is.
    const mc = friendlyAddress(0x51, -1, hash);
    expect(mc.startsWith('Uf')).toBe(true);
    expect(tonNormalizeAddress(mc)).toBe(mc.toLowerCase());
  });
  it('empty and garbage', () => {
    expect(tonNormalizeAddress('')).toBe('');
    expect(tonNormalizeAddress('XYZ')).toBe('xyz');
  });
  it('tonAddressesEqual across formats', () => {
    expect(tonAddressesEqual(friendlyAddress(0x51, 0, hash), `0:${hash}`)).toBe(true);
    expect(tonAddressesEqual(friendlyAddress(0x11, 0, hash), friendlyAddress(0x51, 0, hash))).toBe(true);
    expect(tonAddressesEqual(`0:${hash}`, `0:${'cd'.repeat(32)}`)).toBe(false);
    expect(tonAddressesEqual('', '')).toBe(false);
  });
});

describe('memo + comment extraction', () => {
  it('tonDealMemo', () => {
    expect(tonDealMemo('d_abc123')).toBe('gm:d_abc123');
  });
  it('tonInMsgComment from message and msg_data', () => {
    expect(tonInMsgComment({ in_msg: { message: ' gm:d_x ' } })).toBe('gm:d_x');
    const b64 = Buffer.from('gm:d_y').toString('base64');
    expect(tonInMsgComment({
      in_msg: { message: '', msg_data: { '@type': 'msg.dataText', text: b64 } },
    })).toBe('gm:d_y');
    expect(tonInMsgComment({ in_msg: {} })).toBe('');
    expect(tonInMsgComment({})).toBe('');
  });
});
