import ClientView from './client-view';
import { Metadata } from 'next';
import { RoleWorkspaceShell } from '@/components/workspace/role-workspace-shell';
import { loadStaffWorkspace } from '@/lib/workspace/load-workspace';
import { resolveWorkspaceRole } from '@/lib/workspace/resolve-workspace-role';

export const metadata: Metadata = {
  title: 'ผู้ตรวจเอกสาร | GACP Platform',
  description: 'ผู้ตรวจเอกสาร คิวงานตรวจเอกสารและการติดตามกำหนดเวลา GACP',
};

export default async function Page() {
  const loaded = await loadStaffWorkspace();
  const showWorkspace = loaded.kind === 'ready' && resolveWorkspaceRole(loaded.rawRole) === 'reviewer';
  return (
    <main className="h-full min-h-screen w-full">
      {showWorkspace && loaded.kind === 'ready' ? <RoleWorkspaceShell model={loaded.model} /> : null}
      <ClientView />
    </main>
  );
}
