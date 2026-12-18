'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface DeepWaveButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'hero' | 'bullseye' | 'icon' | 'icon-square' | 'button';
  speed?: 'fast';
  children: ReactNode;
}

export function DeepWaveButton({
  variant = 'button',
  speed = 'fast',
  className = '',
  children,
  type = 'button',
  ...rest
}: DeepWaveButtonProps) {
  const rings = variant === 'button' ? ['outer', 'middle'] : ['outer', 'middle', 'inner'];
  return (
    <span className={`dwb dwb--${variant}${speed ? ` dwb--${speed}` : ''}`}>
      {rings.map((ring) => (
        <span
          key={ring}
          aria-hidden="true"
          className={`ring dwb__ring ring--${ring} dwb__ring--${ring}`}
        />
      ))}
      <button type={type} className={`dwb__btn dwb__core ${className}`.trim()} {...rest}>
        <span>{children}</span>
      </button>
    </span>
  );
}
export default DeepWaveButton;
