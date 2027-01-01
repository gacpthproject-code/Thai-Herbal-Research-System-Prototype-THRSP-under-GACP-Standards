'use client';

import { RefreshCcw } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/primitives/button';

export function AdminDashboardRefresh() {
  const router = useRouter();
  return (
    <Button
      variant="outline"
      size="sm"
      className="rounded-xl border-white/20 bg-white/10 text-white hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-offset-2"
      onClick={() => router.refresh()}
    >
      <RefreshCcw className="mr-2 h-4 w-4" aria-hidden="true" /> รีเฟรช
    </Button>
  );
}
