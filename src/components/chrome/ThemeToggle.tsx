'use client';

import { Moon, Sun } from 'lucide-react';
import { useI18n } from '@/components/providers/I18nProvider';
import { useTheme } from '@/components/providers/ThemeProvider';

export function ThemeToggle({
  className = '',
  standalone = false,
}: {
  className?: string;
  standalone?: boolean;
}) {
  const { toggleTheme } = useTheme();
  const { t } = useI18n();
  const label = t('theme.toggle');
  return (
    <button
      type="button"
      className={`theme-toggle${standalone ? ' standalone-theme' : ''}${className ? ` ${className}` : ''}`}
      title={label}
      aria-label={label}
      onClick={toggleTheme}
    >
      <Sun className="icon-sun" size={18} strokeWidth={2.2} aria-hidden="true" />
      <Moon className="icon-moon" size={18} strokeWidth={2.2} aria-hidden="true" />
    </button>
  );
}
export default ThemeToggle;
