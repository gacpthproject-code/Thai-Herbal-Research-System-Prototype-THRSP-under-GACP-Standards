import type { QueueSlaState } from './workspace-types';

export const SLA_AT_RISK_MS = 48 * 60 * 60 * 1000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function firstDateString(candidates: unknown[]): string | null {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return null;
}

function rowWorkflowState(row: Record<string, unknown>): string {
  const workflowState = typeof row.workflowState === 'string' ? row.workflowState.trim() : '';
  if (workflowState) return workflowState.toUpperCase();
  const status = typeof row.status === 'string' ? row.status.trim() : '';
  return status.toUpperCase();
}

function explicitDueAtFromRow(row: Record<string, unknown>): string | null {
  const sla = asRecord(row.sla);
  return firstDateString([
    row.revisionDueAt,
    row.dueAt,
    row.correctionDueAt,
    sla?.dueAt,
  ]);
}

function scheduledDateFromRow(row: Record<string, unknown>): string | null {
  return firstDateString([row.scheduledDate]);
}

export function dueAtFromRow(row: Record<string, unknown>): string | null {
  return explicitDueAtFromRow(row) ?? scheduledDateFromRow(row);
}

export function slaStateFromDueAt(dueAt: string | null, now: Date = new Date()): QueueSlaState {
  if (!dueAt) return 'unknown';
  const dueMs = Date.parse(dueAt);
  if (Number.isNaN(dueMs)) return 'unknown';
  const remaining = dueMs - now.getTime();
  if (remaining < 0) return 'overdue';
  if (remaining <= SLA_AT_RISK_MS) return 'due_soon';
  return 'on_track';
}

export function slaStateFromRow(row: Record<string, unknown>, now: Date = new Date()): QueueSlaState {
  const explicitDueAt = explicitDueAtFromRow(row);
  if (explicitDueAt) return slaStateFromDueAt(explicitDueAt, now);

  // Auditor dashboard overdue (P1-H): scheduledDate is an inspection due date
  // only while the application is still AUDIT_CONFIRMED. Later statuses keep
  // the original visit date, but the backend never counts those rows overdue.
  const scheduledDate = scheduledDateFromRow(row);
  if (scheduledDate) {
    if (rowWorkflowState(row) === 'AUDIT_CONFIRMED') {
      return slaStateFromDueAt(scheduledDate, now);
    }
    return 'unknown';
  }

  const sla = asRecord(row.sla);
  if (sla?.isOverdue === true || row.overdue === true || row.isOverdue === true) return 'overdue';
  if (sla?.dueSoon === true || row.dueSoon === true) return 'due_soon';
  return 'unknown';
}
