'use client';

import type { ReactNode } from 'react';
import { ThemeProvider } from './ThemeProvider';
import { I18nProvider } from './I18nProvider';
import { NotifyProvider } from './NotifyProvider';
import { ModalProvider } from './ModalProvider';
import { AuthProvider } from './AuthProvider';
import { LiveDealsProvider } from './LiveDealsProvider';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <I18nProvider>
        <NotifyProvider>
          <ModalProvider>
            <AuthProvider>
              <LiveDealsProvider>{children}</LiveDealsProvider>
            </AuthProvider>
          </ModalProvider>
        </NotifyProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
export default AppProviders;

export { useTheme, type Theme } from './ThemeProvider';
export { useI18n } from './I18nProvider';
export { useAuth } from './AuthProvider';
export { useNotify, type NotifyKind, type NotifyOpts } from './NotifyProvider';
export { useModal, type ConfirmOpts, type AlertOpts } from './ModalProvider';
export { useLiveDeals, type LiveEvent, type DealChange } from './LiveDealsProvider';
