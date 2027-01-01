import type { QueueSlaState } from './workspace-types';

export const SLA_AT_RISK_MS = 48 * 60 * 60 * 1000;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function dueAtFromRow(row: Record<string, unknown>): string | null {
  const sla = asRecord(row.sla);
  const candidates = [
    row.revisionDueAt,
    row.dueAt,
    row.correctionDueAt,
    sla?.dueAt,
    row.scheduledDate,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return null;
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
  const dueAt = dueAtFromRow(row);
  if (dueAt) return slaStateFromDueAt(dueAt, now);
  const sla = asRecord(row.sla);
  if (sla?.isOverdue === true || row.overdue === true || row.isOverdue === true) return 'overdue';
  if (sla?.dueSoon === true || row.dueSoon === true) return 'due_soon';
  return 'unknown';
}
