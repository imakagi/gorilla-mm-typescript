'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Bell, FileText, LayoutDashboard, MessageSquare, Moon, ShoppingCart, Sun, User, X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/components/providers/AuthProvider';
import { useI18n } from '@/components/providers/I18nProvider';
import { useTheme } from '@/components/providers/ThemeProvider';
import { UserAvatar } from '@/components/common/UserAvatar';

export interface NavItem {
  key: string;
  href: string;
  labelKey?: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { key: 'deals', href: '/dashboard', labelKey: 'nav.deals', label: 'Deals', icon: LayoutDashboard },
  { key: 'market', href: '/market', label: 'Market', icon: ShoppingCart },
  { key: 'chat', href: '/chat', labelKey: 'nav.chat', label: 'Chat', icon: MessageSquare },
  { key: 'logs', href: '/logs', labelKey: 'nav.logs', label: 'My Logs', icon: FileText },
  { key: 'notifications', href: '/notifications', label: 'Notifications', icon: Bell },
  { key: 'profile', href: '/profile', labelKey: 'nav.profile', label: 'Profile', icon: User },
];

const CSS = `
.gm-drawer-backdrop{position:fixed;inset:0;background:rgba(0,0,0,0.55);opacity:0;pointer-events:none;transition:opacity 220ms ease;z-index:9000}
.gm-drawer-backdrop.open{opacity:1;pointer-events:auto}
.gm-drawer{position:fixed;top:0;right:0;bottom:0;width:min(86vw,320px);background:var(--bg);border-left:1px solid var(--line);transform:translateX(100%);transition:transform 260ms cubic-bezier(0.2,0.7,0.2,1);z-index:9001;display:flex;flex-direction:column;border-radius:0}
.gm-drawer.open{transform:translateX(0)}
.gm-drawer-head{display:flex;align-items:center;justify-content:space-between;padding:16px 18px;border-bottom:1px solid var(--line)}
.gm-drawer-head .gm-drawer-user{display:flex;align-items:center;gap:10px}
.gm-drawer-head .gm-drawer-avatar{width:34px;height:34px;background:var(--bg-1);overflow:hidden;flex-shrink:0;position:relative;display:inline-flex}
.gm-drawer-head .gm-drawer-username{font-size:14px;font-weight:600;color:var(--ink);max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gm-drawer-close{width:32px;height:32px;background:transparent;border:none;color:var(--ink-3);cursor:pointer;padding:0;display:inline-flex;align-items:center;justify-content:center}
.gm-drawer-close:hover{color:var(--ink)}
.gm-drawer-nav{display:flex;flex-direction:column;padding:8px 0;flex:1}
.gm-drawer-link{display:flex;align-items:center;gap:12px;padding:14px 18px;font-size:15px;font-weight:500;color:var(--ink);text-decoration:none;border-left:2px solid transparent;transition:background 120ms,border-color 120ms}
.gm-drawer-link:hover{background:var(--bg-1);text-decoration:none}
.gm-drawer-link.active{background:var(--bg-1);color:var(--blue);border-left-color:var(--blue)}
.gm-drawer-link svg{flex-shrink:0}
.gm-drawer-foot{padding:14px 18px;border-top:1px solid var(--line);display:flex;align-items:center;justify-content:space-between;gap:12px}
.gm-drawer-foot .gm-drawer-theme{background:transparent;border:1px solid var(--line);color:var(--ink-2);cursor:pointer;height:36px;padding:0 12px;font-size:13px;font-weight:600;display:inline-flex;align-items:center;gap:8px;border-radius:0}
.gm-drawer-foot .gm-drawer-theme:hover{background:var(--bg-1);color:var(--ink)}
@media (prefers-reduced-motion:reduce){.gm-drawer,.gm-drawer-backdrop{transition:none!important}}
`;

export function MobileDrawer({
  open,
  onClose,
  active,
}: {
  open: boolean;
  onClose: () => void;
  active?: string;
}) {
  const { user, logout } = useAuth();
  const { t } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!document.getElementById('gm-drawer-style')) {
      const style = document.createElement('style');
      style.id = 'gm-drawer-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const raf = requestAnimationFrame(() => setShown(true));
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      document.addEventListener('keydown', onKey);
      return () => {
        cancelAnimationFrame(raf);
        document.removeEventListener('keydown', onKey);
      };
    }
    setShown(false);
    const timer = setTimeout(() => setMounted(false), 280);
    return () => clearTimeout(timer);
  }, [open, onClose]);

  if (!mounted) return null;
  const username = user?.username ? `@${user.username}` : (user?.email || '—');

  return (
    <>
      <div
        className={`gm-drawer-backdrop${shown ? ' open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`gm-drawer${shown ? ' open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
      >
        <div className="gm-drawer-head">
          <div className="gm-drawer-user">
            <span className="gm-drawer-avatar">
              <UserAvatar user={user} size={34} fontPx={14} />
            </span>
            <span className="gm-drawer-username">{username}</span>
          </div>
          <button type="button" className="gm-drawer-close" aria-label="Close" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <nav className="gm-drawer-nav">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.key}
                href={item.href}
                className={`gm-drawer-link${active === item.key ? ' active' : ''}`}
                onClick={onClose}
              >
                <Icon size={18} aria-hidden="true" />
                {item.labelKey ? t(item.labelKey) : item.label}
              </Link>
            );
          })}
        </nav>
        <div className="gm-drawer-foot">
          <button
            type="button"
            className="gm-drawer-theme"
            aria-label={t('theme.toggle')}
            onClick={toggleTheme}
          >
            {theme === 'dark'
              ? <><Moon size={15} aria-hidden="true" /> Dark</>
              : <><Sun size={15} aria-hidden="true" /> Light</>}
          </button>
          <button
            type="button"
            className="gm-drawer-theme"
            style={{ color: 'var(--red,#FF4D4F)' }}
            onClick={() => { void logout(); }}
          >
            {t('nav.signout')}
          </button>
        </div>
      </aside>
    </>
  );
}
export default MobileDrawer;
