import { describe, expect, it } from '@jest/globals';
import { slaStateFromDueAt, slaStateFromRow } from '../sla';

const NOW = new Date('2026-09-17T00:00:00.000Z');

describe('SLA state from a real due date', () => {
  it('marks a past due date overdue', () => {
    expect(slaStateFromDueAt('2026-09-16T23:59:59.000Z', NOW)).toBe('overdue');
  });

  it('marks a due date within 48 hours at risk', () => {
    expect(slaStateFromDueAt('2026-09-18T00:00:00.000Z', NOW)).toBe('due_soon');
  });

  it('marks a due date more than 48 hours away on track', () => {
    expect(slaStateFromDueAt('2026-09-20T00:00:01.000Z', NOW)).toBe('on_track');
  });

  it('does not treat a missing or invalid due date as on track', () => {
    expect(slaStateFromDueAt(null, NOW)).toBe('unknown');
    expect(slaStateFromDueAt('not-a-date', NOW)).toBe('unknown');
    expect(slaStateFromRow({ scheduledDate: undefined }, NOW)).toBe('unknown');
  });

  it('reads revisionDueAt from the reviewer queue payload', () => {
    expect(slaStateFromRow({ revisionDueAt: '2026-09-16T00:00:00.000Z' }, NOW)).toBe('overdue');
  });
});

describe('auditor inspection SLA matches the backend AUDIT_CONFIRMED rule', () => {
  const PAST = '2026-09-16T00:00:00.000Z';
  const NEAR = '2026-09-18T00:00:00.000Z';
  const FUTURE = '2026-09-20T00:00:01.000Z';
  const POST_INSPECTION_STATUSES = [
    'AUDIT_PASSED',
    'AUDIT_NOT_PASSED',
    'CAR_PENDING',
    'CAR_REVIEWING',
    'APPROVED',
    'CERTIFIED',
  ] as const;

  it('marks a past AUDIT_CONFIRMED scheduledDate overdue', () => {
    expect(slaStateFromRow({
      workflowState: 'AUDIT_CONFIRMED',
      status: 'AUDIT_CONFIRMED',
      scheduledDate: PAST,
    }, NOW)).toBe('overdue');
  });

  it('marks a near AUDIT_CONFIRMED scheduledDate at risk', () => {
    expect(slaStateFromRow({
      workflowState: 'AUDIT_CONFIRMED',
      status: 'AUDIT_CONFIRMED',
      scheduledDate: NEAR,
    }, NOW)).toBe('due_soon');
  });

  it('marks a future AUDIT_CONFIRMED scheduledDate on track', () => {
    expect(slaStateFromRow({
      workflowState: 'AUDIT_CONFIRMED',
      status: 'AUDIT_CONFIRMED',
      scheduledDate: FUTURE,
    }, NOW)).toBe('on_track');
  });

  it.each(POST_INSPECTION_STATUSES)(
    'does not mark a past scheduledDate overdue after inspection status %s',
    (status) => {
      const state = slaStateFromRow({
        workflowState: status,
        status,
        scheduledDate: PAST,
      }, NOW);
      expect(state).not.toBe('overdue');
      expect(state).not.toBe('due_soon');
      expect(state).toBe('unknown');
    },
  );

  it('treats a missing AUDIT_CONFIRMED scheduledDate as unknown', () => {
    expect(slaStateFromRow({
      workflowState: 'AUDIT_CONFIRMED',
      status: 'AUDIT_CONFIRMED',
    }, NOW)).toBe('unknown');
    expect(slaStateFromRow({
      workflowState: 'AUDIT_CONFIRMED',
      status: 'AUDIT_CONFIRMED',
      scheduledDate: '',
    }, NOW)).toBe('unknown');
  });
});
