'use client';

import Link from 'next/link';
import { useI18n } from '@/components/providers/I18nProvider';

export function Footer() {
  const { t } = useI18n();
  return (
    <footer
      style={{
        borderTop: '1px solid var(--line)', marginTop: 60, padding: '30px 20px',
        textAlign: 'center', background: 'var(--bg-1)',
      }}
    >
      <div style={{ maxWidth: 1200, margin: '0 auto' }}>
        <div
          style={{
            display: 'flex', justifyContent: 'center', gap: 24, marginBottom: 16, flexWrap: 'wrap',
          }}
        >
          <Link
            href="/privacy"
            style={{ color: 'var(--ink)', textDecoration: 'none', fontWeight: 500, fontSize: 14 }}
          >
            {t('nav.privacy')}
          </Link>
          <Link
            href="/terms"
            style={{ color: 'var(--ink)', textDecoration: 'none', fontWeight: 500, fontSize: 14 }}
          >
            {t('nav.terms')}
          </Link>
        </div>
        <div style={{ color: 'var(--ink-3)', fontSize: 12, lineHeight: 1.6 }}>
          <p style={{ margin: 0 }}>© 2025 Gorilla MM. Notarized peer-to-peer escrow.</p>
          <p style={{ margin: '4px 0 0' }}>
            No central authority. No middleman. Pure cryptographic proof.
          </p>
        </div>
      </div>
    </footer>
  );
}
export default Footer;
