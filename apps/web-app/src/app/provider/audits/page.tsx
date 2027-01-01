import ClientView from './client-view';
import { Metadata } from 'next';
import { RoleWorkspaceShell } from '@/components/workspace/role-workspace-shell';
import { loadStaffWorkspace } from '@/lib/workspace/load-workspace';
import { resolveWorkspaceRole } from '@/lib/workspace/resolve-workspace-role';

export const metadata: Metadata = {
  title: 'งานตรวจประเมิน | GACP Platform',
  description: 'การตรวจประเมินภาคสนาม GACP · งานของผู้ตรวจ',
};

export default async function Page() {
  const loaded = await loadStaffWorkspace();
  const role = loaded.kind === 'ready' ? resolveWorkspaceRole(loaded.rawRole) : null;
  const showWorkspace = role === 'auditor' || role === 'head_auditor';
  return (
    <main className="h-full min-h-screen w-full">
      {showWorkspace && loaded.kind === 'ready' ? (
        <RoleWorkspaceShell model={loaded.model} suppressApplicationNumbers />
      ) : null}
      <ClientView />
    </main>
  );
}
