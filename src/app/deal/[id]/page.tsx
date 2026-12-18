'use client';

import { use } from 'react';
import { DealDetail } from '@/components/deals/DealDetail';

export default function DealByIdPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <DealDetail publicId={decodeURIComponent(id)} />;
}
