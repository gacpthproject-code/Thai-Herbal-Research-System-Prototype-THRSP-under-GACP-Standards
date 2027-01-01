import { STATUS_LABELS } from '@/lib/constants/workflow-states';
import { formatThaiDate } from '@/lib/format/thai-date';
import type {
  QueueSlaState,
  QueueSummaryRow,
  RoleWorkspaceModel,
  WorkspaceActivityItem,
  WorkspaceKpiMetric,
  WorkspaceRole,
} from './workspace-types';
import { resolveWorkspaceRole, roleWorkspaceConfig } from './resolve-workspace-role';

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function statusLabel(status: string): string {
  const key = status.toUpperCase();
  return (STATUS_LABELS as Record<string, string>)[key] || status || '-';
}

function slaFrom(row: Record<string, unknown>): QueueSlaState {
  const sla = asRecord(row.sla);
  if (sla?.isOverdue === true || row.overdue === true || row.isOverdue === true) return 'overdue';
  if (sla?.dueSoon === true || row.dueSoon === true) return 'due_soon';
  if (sla || row.dueAt || row.scheduledDate) return 'on_track';
  return 'unknown';
}

function applicantName(row: Record<string, unknown>): string {
  const direct = asString(row.applicantName);
  if (direct) return direct;
  const applicant = asRecord(row.applicant);
  const health = asRecord(row.health);
  const fromApplicant = [asString(applicant?.firstName), asString(applicant?.lastName)].filter(Boolean).join(' ');
  if (fromApplicant) return fromApplicant;
  const fromHealth = [asString(health?.firstName), asString(health?.lastName)].filter(Boolean).join(' ');
  return fromHealth || '-';
}

export function toQueueSummaryRow(value: unknown): QueueSummaryRow | null {
  const row = asRecord(value);
  if (!row) return null;
  const id = asString(row.id) || asString(row.applicationId);
  if (!id) return null;
  const status = asString(row.workflowState) || asString(row.status);
  const applicationNumber = asString(row.applicationNumber) || `APP-${id.slice(-6).toUpperCase()}`;
  const updatedAt = asString(row.updatedAt) || asString(row.scheduledDate) || asString(row.submittedAt) || null;
  return {
    id,
    applicationNumber,
    applicantName: applicantName(row),
    status: status || '-',
    statusLabel: statusLabel(status),
    sla: slaFrom(row),
    href: `/provider/applications/${id}`,
    updatedAt,
  };
}

function queueFromItems(items: unknown[]): QueueSummaryRow[] {
  return items.map(toQueueSummaryRow).filter((row): row is QueueSummaryRow => row !== null);
}

function kpi(id: string, label: string, value: number | null, tone: WorkspaceKpiMetric['tone'], href?: string): WorkspaceKpiMetric {
  return href ? { id, label, value, tone, href } : { id, label, value, tone };
}

function activityFromQueue(queue: QueueSummaryRow[]): WorkspaceActivityItem[] {
  return queue.slice(0, 8).map((row) => ({
    id: row.id,
    title: `${row.applicationNumber} · ${row.statusLabel}`,
    detail: row.applicantName,
    occurredAt: row.updatedAt,
    href: row.href,
  }));
}

function reviewerModel(data: Record<string, unknown>): Pick<RoleWorkspaceModel, 'kpis' | 'queue' | 'activity'> {
  const queues = asRecord(data.queues);
  const pending = asArray(asRecord(queues?.pendingReview)?.items);
  const revision = asArray(asRecord(queues?.awaitingRevision)?.items);
  const approved = asArray(asRecord(queues?.approvedWaitingPhase2)?.items);
  const queue = queueFromItems([...pending, ...revision, ...approved]);
  const rawKpi = asRecord(data.kpi);
  return {
    kpis: [
      kpi('pending', 'รอตรวจ', asNumber(rawKpi?.pending), 'info', '/provider/reviewer'),
      kpi('dueIn48h', 'ครบกำหนดใน 48 ชม.', asNumber(rawKpi?.dueIn48h), 'warning'),
      kpi('overdueOrExpired', 'เกินกำหนด/หมดอายุ', asNumber(rawKpi?.overdueOrExpired), 'danger'),
      kpi('reviewedToday', 'ตรวจแล้ววันนี้', asNumber(rawKpi?.reviewedToday), 'success'),
    ],
    queue,
    activity: activityFromQueue(queue),
  };
}

function schedulerModel(data: Record<string, unknown>): Pick<RoleWorkspaceModel, 'kpis' | 'queue' | 'activity'> {
  const queues = asRecord(data.queues);
  const queue = queueFromItems([
    ...asArray(asRecord(queues?.readyForReview)?.items),
    ...asArray(asRecord(queues?.readyToSchedule)?.items),
    ...asArray(asRecord(queues?.scheduledUpcoming)?.items),
    ...asArray(asRecord(queues?.reinspectionRequired)?.items),
    ...asArray(asRecord(queues?.awaitingApplicant)?.items),
  ]);
  const rawKpi = asRecord(data.kpi);
  return {
    kpis: [
      kpi('pendingScheduling', 'รอจัดตาราง', asNumber(rawKpi?.pendingScheduling), 'warning', '/provider/coordinator'),
      kpi('scheduledToday', 'นัดวันนี้', asNumber(rawKpi?.scheduledToday), 'info'),
      kpi('scheduledThisWeek', 'นัดสัปดาห์นี้', asNumber(rawKpi?.scheduledThisWeek), 'neutral'),
      kpi('overdue', 'เกินกำหนด', asNumber(rawKpi?.overdue), 'danger'),
    ],
    queue,
    activity: activityFromQueue(queue),
  };
}

function auditorModel(data: Record<string, unknown>): Pick<RoleWorkspaceModel, 'kpis' | 'queue' | 'activity'> {
  const queues = asRecord(data.queues);
  const queue = queueFromItems([
    ...asArray(asRecord(queues?.todayUpcoming)?.items),
    ...asArray(asRecord(queues?.inProgress)?.items),
    ...asArray(asRecord(queues?.followUps)?.items),
  ]);
  const rawKpi = asRecord(data.kpi);
  return {
    kpis: [
      kpi('pendingResults', 'รอผลตรวจ', asNumber(rawKpi?.pendingResults), 'warning', '/provider/audits'),
      kpi('auditedToday', 'ตรวจแล้ววันนี้', asNumber(rawKpi?.auditedToday), 'success'),
      kpi('scheduledThisWeek', 'นัดสัปดาห์นี้', asNumber(rawKpi?.scheduledThisWeek), 'info'),
      kpi('overdue', 'เกินกำหนด', asNumber(rawKpi?.overdue), 'danger'),
    ],
    queue,
    activity: activityFromQueue(queue),
  };
}

function approverModel(data: Record<string, unknown>): Pick<RoleWorkspaceModel, 'kpis' | 'queue' | 'activity'> {
  const items = asArray(data.items);
  const queue = queueFromItems(items).map((row) => ({
    ...row,
    href: `/provider/certification-decisions/${row.id}`,
  }));
  return {
    kpis: [
      kpi('awaitingDecision', 'รอตัดสิน', asNumber(data.total) ?? (items.length > 0 ? items.length : 0), 'warning', '/provider/certification-decisions'),
    ],
    queue,
    activity: activityFromQueue(queue),
  };
}

function adminModel(data: Record<string, unknown>): Pick<RoleWorkspaceModel, 'kpis' | 'queue' | 'activity'> {
  const rawKpi = asRecord(data.kpi);
  const timeline = asArray(data.timeline);
  const queue = queueFromItems(timeline);
  const activity = timeline.map((entry, index) => {
    const row = asRecord(entry);
    const id = asString(row?.id) || `activity-${index}`;
    const status = asString(row?.status);
    return {
      id,
      title: asString(row?.applicationNumber) || id,
      detail: `${statusLabel(status)} · ${asString(row?.applicantName) || '-'}`,
      occurredAt: asString(row?.updatedAt) || null,
      href: `/provider/applications/${id}`,
    };
  });
  return {
    kpis: [
      kpi('total', 'คำขอทั้งหมด', asNumber(rawKpi?.total), 'neutral'),
      kpi('inReview', 'ตรวจเอกสาร', asNumber(rawKpi?.inReview), 'info', '/provider/applications'),
      kpi('auditPhase', 'ขั้นตรวจแปลง', asNumber(rawKpi?.auditPhase), 'warning', '/provider/audits'),
      kpi('slaBreach', 'เลยกำหนดเวลา', asNumber(rawKpi?.slaBreach), 'danger'),
      kpi('unassigned', 'ยังไม่ได้มอบหมาย', asNumber(rawKpi?.unassigned), 'warning', '/provider/coordinator'),
      kpi('certified', 'ออกใบรับรองแล้ว', asNumber(rawKpi?.certified), 'success'),
    ],
    queue,
    activity,
  };
}

function fallbackApplicationsModel(data: Record<string, unknown>): Pick<RoleWorkspaceModel, 'kpis' | 'queue' | 'activity'> {
  const queue = queueFromItems(asArray(data.applications));
  return {
    kpis: [
      kpi('totalQueue', 'งานในคิว', queue.length > 0 ? queue.length : (asArray(data.applications).length === 0 ? 0 : null), 'neutral'),
    ],
    queue,
    activity: activityFromQueue(queue),
  };
}

export function emptyWorkspaceModel(rawRole: string, firstName: string, fetchError: string | null): RoleWorkspaceModel {
  const role = resolveWorkspaceRole(rawRole);
  const config = role ? roleWorkspaceConfig(role) : null;
  return {
    role,
    rawRole,
    config,
    kpis: [],
    queue: [],
    tasks: config?.tasks ?? [],
    activity: [],
    fetchError,
    firstName,
  };
}

export function mapWorkspacePayload(
  rawRole: string,
  firstName: string,
  payload: unknown,
): RoleWorkspaceModel {
  const role = resolveWorkspaceRole(rawRole);
  const config = role ? roleWorkspaceConfig(role) : null;
  const data = asRecord(payload);
  if (!data) {
    return emptyWorkspaceModel(rawRole, firstName, 'Unable to load dashboard data');
  }

  let mapped: Pick<RoleWorkspaceModel, 'kpis' | 'queue' | 'activity'>;
  switch (role) {
    case 'reviewer':
      mapped = reviewerModel(data);
      break;
    case 'scheduler':
      mapped = schedulerModel(data);
      break;
    case 'auditor':
    case 'head_auditor':
      mapped = auditorModel(data);
      break;
    case 'approver':
      mapped = approverModel(data);
      break;
    case 'system_admin_dtam':
      mapped = adminModel(data);
      break;
    case null:
      mapped = fallbackApplicationsModel(data);
      break;
    default: {
      const exhaustive: never = role;
      return exhaustive;
    }
  }

  return {
    role,
    rawRole,
    config,
    kpis: mapped.kpis,
    queue: mapped.queue,
    tasks: config?.tasks ?? [],
    activity: mapped.activity,
    fetchError: null,
    firstName,
  };
}

export function formatWorkspaceWhen(value: string | null): string {
  if (!value) return '-';
  return formatThaiDate(value);
}

export function workspaceDataPath(role: WorkspaceRole | null): string {
  switch (role) {
    case 'reviewer':
      return '/api/provider/reviewer/dashboard?limit=100';
    case 'scheduler':
      return '/api/provider/scheduler/dashboard?limit=100';
    case 'auditor':
    case 'head_auditor':
      return '/api/provider/auditor/dashboard?limit=100';
    case 'approver':
      return '/api/provider/auditor/final-approval-queue';
    case 'system_admin_dtam':
      return '/api/provider/admin/dashboard';
    case null:
      return '/api/provider/applications?limit=100';
    default: {
      const exhaustive: never = role;
      return exhaustive;
    }
  }
}
