import type { NextConfig } from 'next';

const legacy: Array<[string, string]> = [
  ['/index.html', '/'],
  ['/login.html', '/login'],
  ['/dashboard.html', '/dashboard'],
  ['/deal.html', '/deal'],
  ['/chat.html', '/chat'],
  ['/market.html', '/market'],
  ['/notifications.html', '/notifications'],
  ['/logs.html', '/logs'],
  ['/profile.html', '/profile'],
  ['/privacy.html', '/privacy'],
  ['/terms.html', '/terms'],
];

const nextConfig: NextConfig = {
  async redirects() {
    return legacy.map(([source, destination]) => ({ source, destination, permanent: true }));
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        source: '/api/(.*)',
        headers: [{ key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, max-age=0' }],
      },
    ];
  },
};

export default nextConfig;
