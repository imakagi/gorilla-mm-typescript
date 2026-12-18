'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { Menu } from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { UserAvatar } from '@/components/common/UserAvatar';
import { Footer } from './Footer';
import { LanguageMenu } from './LanguageMenu';
import { MobileDrawer, NAV_ITEMS } from './MobileDrawer';
import { NotificationBell } from './NotificationBell';
import { ThemeToggle } from './ThemeToggle';

const CSS = `
.gm-mark-anim{display:inline-block;transition:transform 320ms cubic-bezier(0.2,0.7,0.2,1)}
.chrome-brand:hover .gm-mark-anim{transform:translateX(4px) scale(1.08)}
.chrome-burger{display:none}
.chrome-mobile-only{display:none}
@media (max-width:720px){
  .chrome-burger{display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;background:transparent;border:1px solid var(--line);color:var(--ink);cursor:pointer;padding:0;border-radius:0}
  .chrome-burger:hover{background:var(--bg-1)}
  .chrome-burger:focus-visible{outline:1px solid var(--blue);outline-offset:0}
  .chrome-mobile-only{display:inline-flex}
}
`;

export function ChromeHeader({ active }: { active?: string }) {
  const { user } = useAuth();
  const { t } = useI18n();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!document.getElementById('gm-chrome-style')) {
      const style = document.createElement('style');
      style.id = 'gm-chrome-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
  }, []);

  return (
    <>
      <header className="app-chrome">
        <div className="chrome-inner">
          <Link href="/dashboard" className="chrome-brand" aria-label="Gorilla MM">
            <img
              src="/logo-mark.svg"
              alt=""
              className="chrome-mark gm-mark-anim"
              width={36}
              height={36}
              style={{ objectFit: 'cover' }}
            />
            <span className="chrome-name">GORILLA</span>
          </Link>
          <nav className="chrome-nav" aria-label="Primary">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.key}
                href={item.href}
                className={`chrome-link${active === item.key ? ' active' : ''}`}
                aria-current={active === item.key ? 'page' : undefined}
              >
                {item.labelKey ? t(item.labelKey) : item.label}
              </Link>
            ))}
          </nav>
          <div className="chrome-right">
            <NotificationBell />
            <LanguageMenu variant="chrome" />
            <ThemeToggle />
            <Link
              href={user ? '/profile' : '/login'}
              className="chrome-user"
              style={{ textDecoration: 'none' }}
              aria-label={t('nav.profile')}
            >
              {user ? (
                <>
                  <span className="chrome-avatar">
                    <UserAvatar user={user} size={30} fontPx={12} />
                  </span>
                  <span className="chrome-username">
                    {user.username ? `@${user.username}` : (user.email || '—')}
                  </span>
                </>
              ) : (
                <span className="chrome-username">{t('auth.tab.signin')}</span>
              )}
            </Link>
            <button
              type="button"
              className="chrome-burger chrome-mobile-only"
              aria-label={t('nav.menu')}
              title={t('nav.menu')}
              onClick={() => setDrawerOpen(true)}
            >
              <Menu size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} active={active} />
    </>
  );
}

export function AppChrome({
  active,
  children,
  footer = true,
  mainClassName,
}: {
  active?: string;
  children: ReactNode;
  footer?: boolean;
  mainClassName?: string;
}) {
  return (
    <>
      <div className="grain" aria-hidden="true" />
      <ChromeHeader active={active} />
      <main className={mainClassName ?? 'page-shell'}>{children}</main>
      {footer ? <Footer /> : null}
    </>
  );
}
export default AppChrome;

export { Footer } from './Footer';
export { LanguageMenu } from './LanguageMenu';
export { MobileDrawer, NAV_ITEMS } from './MobileDrawer';
export { NotificationBell } from './NotificationBell';
export { ThemeToggle } from './ThemeToggle';
