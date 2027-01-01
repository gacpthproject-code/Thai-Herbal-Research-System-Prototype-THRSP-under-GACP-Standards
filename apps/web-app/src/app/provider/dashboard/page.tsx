export const dynamic = 'force-dynamic';

import { redirect } from 'next/navigation';
import ProviderLayout from '../components/provider-layout';
import { RoleWorkspaceShell } from '@/components/workspace/role-workspace-shell';
import { providerLandingPath } from '@/lib/provider-role-config';
import { loadStaffWorkspace } from '@/lib/workspace/load-workspace';

export default async function ProviderDashboardPage() {
  const loaded = await loadStaffWorkspace();
  if (loaded.kind === 'unauthenticated') {
    redirect('/auth/provider/login');
  }
  const landing = providerLandingPath(loaded.rawRole);
  if (landing) {
    redirect(landing);
  }
  return (
    <ProviderLayout title="Officer Dashboard" subtitle="คิวงานและการติดตามกำหนดเวลา">
      <RoleWorkspaceShell model={loaded.model} />
    </ProviderLayout>
  );
}
