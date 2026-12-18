'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { getToken } from '@/lib/api';
import { useAuth } from '@/components/providers/AuthProvider';
import { ChatInbox } from '@/components/chat/ChatInbox';
import { ChatRoom } from '@/components/chat/ChatRoom';

function ChatInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { user, loading } = useAuth();
  const dealId = (params.get('deal') || params.get('d') || '').trim();

  useEffect(() => {
    if (!loading && !user && !getToken()) router.replace('/login');
  }, [loading, user, router]);

  if (!user) {
    return (
      <div className="deals-empty">
        <div className="chat-loading-spinner" style={{ margin: '0 auto 14px' }} />
        <p>Loading your chats…</p>
      </div>
    );
  }
  return dealId ? <ChatRoom dealId={dealId} /> : <ChatInbox />;
}

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="deals-empty"><div className="chat-loading-spinner" style={{ margin: '0 auto 14px' }} /></div>}>
      <ChatInner />
    </Suspense>
  );
}
