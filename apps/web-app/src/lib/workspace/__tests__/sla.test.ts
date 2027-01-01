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
