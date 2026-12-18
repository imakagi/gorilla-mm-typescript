import { chainById } from '@/shared/chains';

export function TokenIcon({ chain, size = 22 }: { chain?: string | null; size?: number }) {
  const meta = chain ? chainById(chain) : null;
  if (!meta) {
    return (
      <span
        aria-hidden="true"
        style={{
          display: 'inline-block', width: size, height: size, borderRadius: '50%',
          background: 'var(--ink-3,#888)', verticalAlign: 'middle',
        }}
      />
    );
  }
  return (
    <span
      style={{
        display: 'inline-block', position: 'relative', verticalAlign: 'middle',
        lineHeight: 0, width: size, height: size,
      }}
    >
      <img
        src={meta.coinLogo}
        alt={meta.symbol}
        width={size}
        height={size}
        style={{ display: 'block', width: size, height: size, borderRadius: '50%', background: '#fff' }}
      />
    </span>
  );
}
export default TokenIcon;
