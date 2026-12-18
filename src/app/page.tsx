'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getToken } from '@/lib/api';

export default function HomePage() {
  const router = useRouter();
  useEffect(() => {
    router.replace(getToken() ? '/dashboard' : '/login');
  }, [router]);
  return (
    <div className="page-auth" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '100vh', gap: 14 }}>
      <div style={{ width: 72, height: 72, borderRadius: 20, backgroundImage: "url('/logo-mark.svg')", backgroundSize: 'cover', backgroundPosition: 'center', boxShadow: '0 8px 24px rgba(59,158,255,0.28)' }} />
      <div style={{ fontSize: 14, color: 'var(--ink-3)' }}>Loading…</div>
    </div>
  );
}
