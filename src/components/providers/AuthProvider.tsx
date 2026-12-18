'use client';

import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { apiCall, clearToken, getToken } from '@/lib/api';
import type { AuthUser } from '@/shared/types';

interface AuthCtx {
  user: AuthUser | null;
  loading: boolean;
  refresh: () => Promise<AuthUser | null>;
  logout: (opts?: { redirect?: boolean }) => Promise<void>;
  setUser: (user: AuthUser | null) => void;
}

const Ctx = createContext<AuthCtx>({
  user: null,
  loading: true,
  refresh: async () => null,
  logout: async () => {},
  setUser: () => {},
});

function toAuthUser(res: Record<string, unknown>): AuthUser {
  const src = (res.user && typeof res.user === 'object'
    ? { ...res, ...(res.user as Record<string, unknown>) }
    : res) as Record<string, unknown>;
  return {
    id: typeof src.id === 'number' ? src.id : undefined,
    email: (src.email as string) || null,
    username: (src.username as string) || null,
    avatar: (src.avatar as string) || null,
    verified: !!src.verified,
    two_fa_enabled: !!src.two_fa_enabled,
    created_at: (src.created_at as string) || null,
    last_login: (src.last_login as string) || null,
    emergency_telegram: (src.emergency_telegram as string) || null,
    telegram_id: (src.telegram_id as string | number) ?? null,
    telegram_username: (src.telegram_username as string) || null,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const refreshSeq = useRef(0);

  const refresh = useCallback(async (): Promise<AuthUser | null> => {
    const seq = ++refreshSeq.current;
    if (!getToken()) {
      if (seq === refreshSeq.current) { setUser(null); setLoading(false); }
      return null;
    }
    const res = await apiCall('auth', { action: 'check' });
    if (seq !== refreshSeq.current) return null;
    if (!res.success) {
      setUser(null);
      setLoading(false);
      return null;
    }
    const next = toAuthUser(res as Record<string, unknown>);
    setUser(next);
    setLoading(false);
    return next;
  }, []);

  useEffect(() => {
    void refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'gm_token') void refresh();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refresh]);

  const logout = useCallback(async (opts?: { redirect?: boolean }) => {
    if (getToken()) {
      try { await apiCall('auth', { action: 'logout' }); } catch { /* ignore */ }
    }
    clearToken();
    setUser(null);
    if (opts?.redirect !== false) window.location.replace('/login');
  }, []);

  const value = useMemo(
    () => ({ user, loading, refresh, logout, setUser }),
    [user, loading, refresh, logout],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthCtx {
  return useContext(Ctx);
}
export default AuthProvider;
