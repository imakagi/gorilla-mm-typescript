export function VerifiedTick({ size = 14, title = 'Verified' }: { size?: number; title?: string }) {
  return (
    <span className="verified-tick" title={title} aria-label={title} role="img">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 1.5l2.39 2.7 3.59-.42.83 3.52 3.19 1.7-1.39 3.34 1.39 3.34-3.19 1.7-.83 3.52-3.59-.42L12 22.5l-2.39-2.7-3.59.42-.83-3.52L2 14.99l1.39-3.34L2 8.31l3.19-1.7.83-3.52 3.59.42L12 1.5zm-1.4 13.6L17 8.7l-1.4-1.4-5 5-2-2L7.2 11.7z" />
      </svg>
    </span>
  );
}
export default VerifiedTick;
