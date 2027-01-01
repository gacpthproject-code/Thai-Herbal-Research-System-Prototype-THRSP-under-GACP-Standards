export const dynamic = 'force-dynamic';

import { redirect } from 'next/navigation';
import { SummaryHeader } from '@/components/feature';
import { RoleWorkspaceShell } from '@/components/workspace/role-workspace-shell';
import { loadAdminWorkspace } from '@/lib/workspace/load-workspace';

export default async function AdminDashboardPage() {
  const loaded = await loadAdminWorkspace();
  if (loaded.kind === 'unauthenticated') {
    redirect('/auth/provider/login');
  }

  return (
    <div className="animate-fade-in space-y-6">
      {/* X5-FIX-B H-11 */}
      <SummaryHeader
        eyebrow="ผู้ให้บริการ · ภาพรวมระบบ"
        title="ภาพรวมการบริหารระบบ"
        description="แดชบอร์ดหลักผู้ดูแลระบบ ข้อมูลจากแหล่งจริงของระบบ"
        className="gov-gradient border-none shadow-xl shadow-primary/20"
      />
      <RoleWorkspaceShell model={loaded.model} />
    </div>
  );
}
