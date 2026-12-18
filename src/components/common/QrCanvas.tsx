'use client';

import { useEffect, useRef } from 'react';
import { drawQr } from '@/lib/qr';

export function QrCanvas({
  value,
  size = 160,
  margin = 2,
  className,
}: {
  value: string;
  size?: number;
  margin?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) {
      drawQr(ref.current, value, {
        size, margin, colorDark: '#0E1117', colorLight: '#FFFFFF',
      });
    }
  }, [value, size, margin]);
  return (
    <canvas
      ref={ref}
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label="QR code"
      style={{ width: size, height: size }}
    />
  );
}
export default QrCanvas;
