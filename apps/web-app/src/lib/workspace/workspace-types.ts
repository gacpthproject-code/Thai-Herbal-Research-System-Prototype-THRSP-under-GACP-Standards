export type WorkspaceRole =
  | 'reviewer'
  | 'scheduler'
  | 'auditor'
  | 'head_auditor'
  | 'approver'
  | 'system_admin_dtam';

export type WorkspaceKpiTone = 'neutral' | 'info' | 'warning' | 'danger' | 'success';

export interface WorkspaceKpiMetric {
  id: string;
  label: string;
  value: number | null;
  tone: WorkspaceKpiTone;
  href?: string;
}

export type QueueSlaState = 'on_track' | 'due_soon' | 'overdue' | 'unknown';

export interface QueueSummaryRow {
  id: string;
  applicationNumber: string;
  applicantName: string;
  status: string;
  statusLabel: string;
  sla: QueueSlaState;
  href: string;
  updatedAt: string | null;
}

export interface WorkspaceTaskItem {
  id: string;
  label: string;
  href: string;
  kind: 'review' | 'schedule' | 'inspect' | 'approve' | 'admin' | 'export';
}

export interface WorkspaceActivityItem {
  id: string;
  title: string;
  detail: string;
  occurredAt: string | null;
  href?: string;
}

export interface WorkspaceNavItem {
  href: string;
  label: string;
  dtamOnly?: boolean;
}

export interface RoleWorkspaceConfig {
  role: WorkspaceRole;
  title: string;
  subtitle: string;
  nav: WorkspaceNavItem[];
  tasks: WorkspaceTaskItem[];
  showDtamAdminWidgets: boolean;
  showCertificationApprovalActions: boolean;
  showDocumentReviewActions: boolean;
}

export interface RoleWorkspaceModel {
  role: WorkspaceRole | null;
  rawRole: string;
  config: RoleWorkspaceConfig | null;
  kpis: WorkspaceKpiMetric[];
  queue: QueueSummaryRow[];
  tasks: WorkspaceTaskItem[];
  activity: WorkspaceActivityItem[];
  fetchError: string | null;
  firstName: string;
}
