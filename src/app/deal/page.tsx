'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { DealDetail } from '@/components/deals/DealDetail';

function DealFromQuery() {
  const params = useSearchParams();
  return <DealDetail publicId={(params.get('id') ?? '').trim()} />;
}

export default function DealPage() {
  return (
    <Suspense fallback={<div className="deals-empty"><div className="chat-loading-spinner" style={{ margin: '0 auto 14px' }} /></div>}>
      <DealFromQuery />
    </Suspense>
  );
}
