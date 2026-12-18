import { chainById } from '../shared/chains';
import { env, isDev } from './env';

export interface VerifyResult {
  ok: boolean;
  verified: boolean;
  error?: string;
  block?: number;
  amount_token?: string;
  recipient?: string;
  sender?: string | null;
}

export function tonEscrowAddress(): string {
  const a = env('GORILLA_TON_CONTRACT_ADDRESS');
  if (a === '' && isDev()) return 'EQDEV_no_contract_configured_set_GORILLA_TON_CONTRACT';
  return a;
}

export function tonDealMemo(publicId: string): string {
  return 'gm:' + publicId;
}

// Decimal string -> BigInt scaled by 10^decimals, truncating past scale (bcmath parity).
function toScaled(v: string, decimals: number): bigint {
  let str = v.trim().toLowerCase();
  let exp = 0;
  const eAt = str.indexOf('e');
  if (eAt >= 0) {
    exp = parseInt(str.slice(eAt + 1), 10) || 0;
    str = str.slice(0, eAt);
  }
  const neg = str.startsWith('-');
  str = str.replace(/^[+-]/, '');
  const [intPart = '0', fracPart = ''] = str.split('.');
  let digits = (intPart || '0') + fracPart;
  const scale = decimals - fracPart.length + exp;
  if (scale >= 0) digits += '0'.repeat(scale);
  else digits = digits.slice(0, Math.max(0, digits.length + scale)) || '0';
  digits = digits.replace(/^0+(?=\d)/, '');
  const n = BigInt(digits || '0');
  return neg ? -n : n;
}

// 0.01% tolerance, exact BigInt math (PHP bcsub/bcmul 0.0001).
export function amountsMatch(expected: string, actual: string, decimals: number): boolean {
  const exp = toScaled(expected, decimals);
  const act = toScaled(actual, decimals);
  const diff = exp > act ? exp - act : act - exp;
  if (exp <= 0n) return diff === 0n;
  return diff * 10000n <= exp;
}

export function weiToToken(wei: string, decimals: number): string {
  if (decimals === 0) return wei;
  let neg = false;
  let w = wei;
  if (w.startsWith('-')) { neg = true; w = w.slice(1); }
  w = w.replace(/^0+/, '') || '0';
  if (w.length <= decimals) w = '0'.repeat(decimals - w.length + 1) + w;
  const intp = w.slice(0, w.length - decimals);
  const frac = w.slice(-decimals).replace(/0+$/, '');
  const out = frac === '' ? intp : `${intp}.${frac}`;
  return neg ? '-' + out : out;
}

export function tonNormalizeAddress(addr: string): string {
  const a = addr.trim();
  if (a === '') return '';
  const raw = a.match(/^(-?\d+):([a-fA-F0-9]{64})$/);
  if (raw) return `${raw[1]}:${raw[2].toLowerCase()}`;
  if (/^[EUk0]Q[A-Za-z0-9_-]{46}$/.test(a)) {
    const bin = Buffer.from(a.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (bin.length !== 36) return a.toLowerCase();
    const wc = bin.readInt8(1);
    const hash = bin.subarray(2, 34).toString('hex');
    return `${wc}:${hash}`;
  }
  return a.toLowerCase();
}

export function tonAddressesEqual(a: string, b: string): boolean {
  const na = tonNormalizeAddress(a);
  const nb = tonNormalizeAddress(b);
  return na !== '' && na === nb;
}

function tonApiBase(): string {
  const base = env('GORILLA_TON_ENDPOINT');
  if (base) return base.replace(/\/$/, '');
  return env('GORILLA_TON_NETWORK', 'mainnet').toLowerCase() === 'testnet'
    ? 'https://testnet.toncenter.com/api/v2'
    : 'https://toncenter.com/api/v2';
}

async function httpGetJson(url: string, headers: Record<string, string> = {}): Promise<any | null> {
  try {
    const resp = await fetch(url, {
      headers: { Accept: 'application/json', ...headers },
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    return await resp.json();
  } catch {
    return null;
  }
}

async function tonFetchAddressTxs(address: string, limit = 25): Promise<any[] | null> {
  const key = env('GORILLA_TON_API_KEY');
  const url = `${tonApiBase()}/getTransactions?address=${encodeURIComponent(address)}&limit=${limit}`;
  const resp = await httpGetJson(url, key ? { 'X-API-Key': key } : {});
  if (!resp || !resp.ok) return null;
  return Array.isArray(resp.result) ? resp.result : [];
}

async function tonFindTxByHash(address: string, hashOrBoc: string): Promise<any | null> {
  const needle = hashOrBoc.trim().toLowerCase();
  const needleStd = needle.replace(/_/g, '/').replace(/-/g, '+').replace(/=+$/, '');
  const txs = await tonFetchAddressTxs(address, 50);
  if (!txs) return null;
  for (const tx of txs) {
    const h = String(tx?.transaction_id?.hash ?? '').toLowerCase();
    const hStd = h.replace(/_/g, '/').replace(/-/g, '+').replace(/=+$/, '');
    if (h === needle || hStd === needleStd) return tx;
    if (/^[a-f0-9]{64}$/.test(needle)) {
      const b64 = Buffer.from(needle, 'hex').toString('base64');
      const b64Std = b64.toLowerCase().replace(/_/g, '/').replace(/-/g, '+').replace(/=+$/, '');
      if (b64.toLowerCase() === h || b64Std === hStd) return tx;
    }
  }
  return null;
}

export function tonInMsgComment(tx: any): string {
  const inMsg = tx?.in_msg ?? {};
  if (typeof inMsg.message === 'string' && inMsg.message !== '') return inMsg.message.trim();
  const md = inMsg.msg_data;
  if (md && md['@type'] === 'msg.dataText' && md.text) {
    return Buffer.from(String(md.text), 'base64').toString('utf8').trim();
  }
  return '';
}

export async function verifyTon(
  tx: string,
  to: string,
  amount: string,
  expectedMemo: string | null = null,
): Promise<VerifyResult> {
  const meta = chainById('ton')!;
  if (to === '') return { ok: true, verified: false, error: 'no escrow address configured' };
  if (tx !== '' && !meta.txRegex.test(tx)) return { ok: true, verified: false, error: 'bad hash' };

  let found: any = null;
  if (tx !== '') {
    found = await tonFindTxByHash(to, tx);
    if (!found) {
      const probe = await tonFetchAddressTxs(to, 1);
      if (probe === null) return { ok: false, verified: false, error: 'toncenter unreachable' };
      return { ok: true, verified: false, error: 'tx not found on escrow address yet' };
    }
  } else if (expectedMemo !== null) {
    const txs = await tonFetchAddressTxs(to, 50);
    if (txs === null) return { ok: false, verified: false, error: 'toncenter unreachable' };
    for (const cand of txs) {
      if (tonInMsgComment(cand) !== expectedMemo) continue;
      const actual = weiToToken(String(cand?.in_msg?.value ?? '0'), meta.decimals);
      if (amountsMatch(amount, actual, meta.decimals)) { found = cand; break; }
    }
    if (!found) return { ok: true, verified: false, error: 'no matching memo/amount yet' };
  } else {
    return { ok: true, verified: false, error: 'need hash or memo' };
  }

  const inMsg = found.in_msg ?? {};
  const destination = String(inMsg.destination ?? '');
  if (!tonAddressesEqual(destination, to)) {
    return { ok: true, verified: false, error: 'recipient mismatch' };
  }
  const actualAmount = weiToToken(String(inMsg.value ?? '0'), meta.decimals);
  if (!amountsMatch(amount, actualAmount, meta.decimals)) {
    return { ok: true, verified: false, error: 'amount mismatch', amount_token: actualAmount };
  }
  if (expectedMemo !== null && tonInMsgComment(found) !== expectedMemo) {
    return {
      ok: true,
      verified: false,
      error: `memo mismatch — buyer must include "${expectedMemo}" in the transfer comment`,
      amount_token: actualAmount,
    };
  }
  const utime = Number(found.utime ?? 0);
  const age = Math.floor(Date.now() / 1000) - utime;
  if (meta.minConfirms > 0 && age < 5) {
    return { ok: true, verified: false, error: 'awaiting masterchain finality (~5s)', amount_token: actualAmount };
  }
  return {
    ok: true,
    verified: true,
    block: Number(found?.transaction_id?.lt ?? 0),
    amount_token: actualAmount,
    recipient: destination,
    sender: inMsg.source ?? null,
  };
}

export async function chainVerifyTx(
  chain: string,
  txHash: string,
  expectedTo: string,
  expectedAmount: string,
  expectedMemo: string | null = null,
): Promise<VerifyResult> {
  if (!chainById(chain)) return { ok: true, verified: false, error: 'unknown chain' };
  try {
    return await verifyTon(txHash, expectedTo, expectedAmount, expectedMemo);
  } catch (e) {
    console.error('[gorilla/chains] verifier crashed:', (e as Error).message);
    return { ok: false, verified: false, error: 'verifier error' };
  }
}
