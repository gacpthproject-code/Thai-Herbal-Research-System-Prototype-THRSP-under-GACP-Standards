'use client';

import { useRouter } from 'next/navigation';

export function WorkspaceRefreshButton({ label }: { label: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      className="rounded-md border border-border bg-card px-3 py-1.5 text-sm font-medium text-foreground hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      onClick={() => router.refresh()}
    >
      {label}
    </button>
  );
}
