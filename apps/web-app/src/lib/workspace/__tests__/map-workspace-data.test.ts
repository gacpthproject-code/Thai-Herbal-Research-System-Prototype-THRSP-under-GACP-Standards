import { describe, expect, it } from '@jest/globals';
import { emptyWorkspaceModel, mapWorkspacePayload } from '../map-workspace-data';

describe('workspace data mapping uses source fields only', () => {
  it('maps reviewer KPI fields from the reviewer dashboard payload', () => {
    const model = mapWorkspacePayload('document_reviewer', 'Ann', {
      queues: {
        pendingReview: { items: [{ id: 'a1', applicationNumber: 'APP-1', applicantName: 'Somchai', workflowState: 'ASSIGNED_FOR_REVIEW', sla: { isOverdue: true } }] },
        awaitingRevision: { items: [] },
        approvedWaitingPhase2: { items: [] },
      },
      kpi: { pending: 4, dueIn48h: 1, overdueOrExpired: 2, reviewedToday: 3 },
    });
    expect(model.kpis.map((metric) => [metric.id, metric.value])).toEqual([
      ['pending', 4],
      ['dueIn48h', 1],
      ['overdueOrExpired', 2],
      ['reviewedToday', 3],
    ]);
    expect(model.queue).toHaveLength(1);
    expect(model.queue[0]?.sla).toBe('overdue');
  });

  it('leaves KPI values null when the source omitted them', () => {
    const model = mapWorkspacePayload('document_reviewer', 'Ann', {
      queues: { pendingReview: { items: [] }, awaitingRevision: { items: [] }, approvedWaitingPhase2: { items: [] } },
      kpi: {},
    });
    expect(model.kpis.every((metric) => metric.value === null)).toBe(true);
    expect(model.queue).toEqual([]);
  });

  it('does not invent queue rows when the payload has none', () => {
    const model = mapWorkspacePayload('system_admin_dtam', 'Admin', {
      kpi: { total: 0, certified: 0, inReview: 0, auditPhase: 0, unassigned: 0, slaBreach: 0 },
      timeline: [],
    });
    expect(model.queue).toEqual([]);
    expect(model.activity).toEqual([]);
  });

  it('fail-closed unknown roles get no DTAM tasks', () => {
    const model = emptyWorkspaceModel('system_admin_platform', 'Pat', null);
    expect(model.role).toBeNull();
    expect(model.config).toBeNull();
    expect(model.tasks).toEqual([]);
  });
});
