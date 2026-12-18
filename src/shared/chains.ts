export interface ChainMeta {
  id: string;
  symbol: string;
  name: string;
  label: string;
  decimals: number;
  minConfirms: number;
  coinLogo: string;
  prefix: string;
  explorerTx: string;
  explorerAddr: string;
  addressRegex: RegExp;
  txRegex: RegExp;
}

export const CHAINS: ChainMeta[] = [
  {
    id: 'ton',
    symbol: 'GRAM',
    name: 'Gram (TON network)',
    label: 'Gram (TON network)',
    decimals: 9,
    minConfirms: 1,
    coinLogo: '/coins/gram.svg',
    prefix: 'UQ/EQ...',
    explorerTx: 'https://tonviewer.com/transaction/',
    explorerAddr: 'https://tonviewer.com/',
    addressRegex: /^(?:[EUk0]Q[A-Za-z0-9_-]{46}|-?\d+:[a-fA-F0-9]{64})$/,
    txRegex: /^(?:[a-fA-F0-9]{64}|[A-Za-z0-9+/=_-]{43,88})$/,
  },
];

export function chainById(id: string): ChainMeta | null {
  return CHAINS.find((c) => c.id === id) ?? null;
}
export function chainValidateAddress(chain: string, addr: string): boolean {
  const m = chainById(chain);
  return !!m && m.addressRegex.test(addr);
}
export function chainValidateTx(chain: string, tx: string): boolean {
  const m = chainById(chain);
  return !!m && m.txRegex.test(tx);
}
