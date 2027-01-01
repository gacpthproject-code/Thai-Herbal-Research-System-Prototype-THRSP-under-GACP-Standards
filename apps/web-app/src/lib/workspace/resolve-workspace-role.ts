import type { RoleWorkspaceConfig, WorkspaceNavItem, WorkspaceRole, WorkspaceTaskItem } from './workspace-types';

const WORKSPACE_ROLE_BY_INPUT: Readonly<Record<string, WorkspaceRole>> = Object.freeze({
  document_reviewer: 'reviewer',
  reviewer: 'reviewer',
  dispatcher: 'scheduler',
  scheduler: 'scheduler',
  field_inspector: 'auditor',
  auditor: 'auditor',
  head_auditor: 'head_auditor',
  certificate_approver: 'approver',
  approver: 'approver',
  system_admin_dtam: 'system_admin_dtam',
});

export function resolveWorkspaceRole(rawRole: string | null | undefined): WorkspaceRole | null {
  const key = String(rawRole || '').trim().toLowerCase();
  if (!key) return null;
  return WORKSPACE_ROLE_BY_INPUT[key] ?? null;
}

export function canSeeDtamAdminWidgets(role: WorkspaceRole | null): boolean {
  return role === 'system_admin_dtam';
}

export function canSeeCertificationApprovalActions(role: WorkspaceRole | null): boolean {
  return role === 'approver';
}

export function canSeeDocumentReviewActions(role: WorkspaceRole | null): boolean {
  return role === 'reviewer';
}

const DTAM_NAV: readonly WorkspaceNavItem[] = Object.freeze([
  { href: '/admin/users', label: 'จัดการผู้ใช้', dtamOnly: true },
  { href: '/admin/settings', label: 'ตั้งค่าระบบ', dtamOnly: true },
  { href: '/provider/datasets', label: 'ส่งออกคลังข้อมูล', dtamOnly: true },
  { href: '/provider/management', label: 'จัดการเจ้าหน้าที่', dtamOnly: true },
]);

function navFor(role: WorkspaceRole): WorkspaceNavItem[] {
  switch (role) {
    case 'reviewer':
      return [
        { href: '/provider/reviewer', label: 'คิวตรวจเอกสาร' },
        { href: '/provider/applications', label: 'รายการคำขอ' },
      ];
    case 'scheduler':
      return [
        { href: '/provider/coordinator', label: 'ศูนย์จัดสรรงาน' },
        { href: '/provider/calendar', label: 'ปฏิทิน' },
        { href: '/provider/scheduler/queue', label: 'คิวจัดตาราง' },
      ];
    case 'auditor':
    case 'head_auditor':
      return [
        { href: '/provider/audits', label: 'งานตรวจแปลง' },
        { href: '/provider/applications', label: 'รายการคำขอ' },
      ];
    case 'approver':
      return [
        { href: '/provider/certification-decisions', label: 'คิวตัดสินให้การรับรอง' },
        { href: '/provider/certificates', label: 'ใบรับรอง' },
      ];
    case 'system_admin_dtam':
      return [
        { href: '/admin/dashboard', label: 'รายงานระบบ' },
        ...DTAM_NAV,
      ];
    default: {
      const exhaustive: never = role;
      return exhaustive;
    }
  }
}

function tasksFor(role: WorkspaceRole): WorkspaceTaskItem[] {
  switch (role) {
    case 'reviewer':
      return [
        { id: 'review-queue', label: 'ตรวจเอกสารคำขอที่ได้รับมอบหมาย', href: '/provider/reviewer', kind: 'review' },
      ];
    case 'scheduler':
      return [
        { id: 'schedule-queue', label: 'จัดตารางตรวจและมอบหมายผู้ตรวจ', href: '/provider/coordinator', kind: 'schedule' },
      ];
    case 'auditor':
    case 'head_auditor':
      return [
        { id: 'inspect-queue', label: 'บันทึกผลตรวจประเมินแปลง', href: '/provider/audits', kind: 'inspect' },
      ];
    case 'approver':
      return [
        { id: 'approve-queue', label: 'ตัดสินให้การรับรอง', href: '/provider/certification-decisions', kind: 'approve' },
      ];
    case 'system_admin_dtam':
      return [
        { id: 'admin-users', label: 'จัดการผู้ใช้ในองค์กร', href: '/admin/users', kind: 'admin' },
        { id: 'admin-export', label: 'ส่งออกชุดข้อมูลวิจัย', href: '/provider/datasets', kind: 'export' },
      ];
    default: {
      const exhaustive: never = role;
      return exhaustive;
    }
  }
}

function titlesFor(role: WorkspaceRole): { title: string; subtitle: string } {
  switch (role) {
    case 'reviewer':
      return { title: 'พื้นที่ทำงานผู้ตรวจเอกสาร', subtitle: 'คิวตรวจเอกสารและกำหนดเวลา' };
    case 'scheduler':
      return { title: 'พื้นที่ทำงานผู้จัดตาราง', subtitle: 'คิวจัดสรรงานและนัดตรวจ' };
    case 'auditor':
      return { title: 'พื้นที่ทำงานผู้ตรวจประเมิน', subtitle: 'งานตรวจแปลงที่ได้รับมอบหมาย' };
    case 'head_auditor':
      return { title: 'พื้นที่ทำงานหัวหน้าผู้ตรวจ', subtitle: 'งานตรวจประเมินที่อยู่ในความรับผิดชอบ' };
    case 'approver':
      return { title: 'พื้นที่ทำงานผู้อนุมัติใบรับรอง', subtitle: 'คิวตัดสินให้การรับรอง' };
    case 'system_admin_dtam':
      return { title: 'พื้นที่ทำงานผู้ดูแลระบบกรม', subtitle: 'ภาพรวมคิวงานและการกำกับระบบ' };
    default: {
      const exhaustive: never = role;
      return exhaustive;
    }
  }
}

export function roleWorkspaceConfig(role: WorkspaceRole): RoleWorkspaceConfig {
  const copy = titlesFor(role);
  return {
    role,
    title: copy.title,
    subtitle: copy.subtitle,
    nav: navFor(role).filter((item) => !item.dtamOnly || canSeeDtamAdminWidgets(role)),
    tasks: tasksFor(role).filter((task) => {
      if (task.kind === 'approve') return canSeeCertificationApprovalActions(role);
      if (task.kind === 'review') return canSeeDocumentReviewActions(role);
      if (task.kind === 'admin' || task.kind === 'export') return canSeeDtamAdminWidgets(role);
      return true;
    }),
    showDtamAdminWidgets: canSeeDtamAdminWidgets(role),
    showCertificationApprovalActions: canSeeCertificationApprovalActions(role),
    showDocumentReviewActions: canSeeDocumentReviewActions(role),
  };
}

export function visibleNavForRole(rawRole: string | null | undefined): WorkspaceNavItem[] {
  const role = resolveWorkspaceRole(rawRole);
  if (!role) return [];
  return roleWorkspaceConfig(role).nav;
}
