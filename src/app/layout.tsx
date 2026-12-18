import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { AppProviders } from '@/components/providers/AppProviders';
import '@/styles/app.css';
import '@/styles/plug.css';
import '@/styles/market.css';
import '@/styles/notifications.css';

export const metadata: Metadata = {
  title: 'Gorilla MM',
  description: 'Encrypted P2P deal escrow. Notarized handshake escrow — Gorilla MM never holds your funds.',
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon.ico', sizes: 'any' },
    ],
    apple: '/apple-touch-icon.png',
  },
  openGraph: {
    title: 'Gorilla MM',
    description: 'Encrypted P2P deal escrow.',
    type: 'website',
    images: ['/icon-512.png'],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0E0E10' },
    { media: '(prefers-color-scheme: light)', color: '#F5F7FA' },
  ],
};

const THEME_SCRIPT = `(function(){try{var t=(localStorage.getItem('gm_theme')||localStorage.getItem('twee_theme'));document.documentElement.setAttribute('data-theme',t==='light'?'light':'dark');var l=localStorage.getItem('gm_lang');if(l){document.documentElement.lang=l;document.documentElement.dir=(l==='ar'?'rtl':'ltr');}}catch(_){}})();`;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <script src="https://telegram.org/js/telegram-web-app.js?56" async />
      </head>
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
