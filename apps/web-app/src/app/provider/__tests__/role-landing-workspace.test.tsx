import * as React from 'react';
import { beforeEach, afterEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const cookieGet = jest.fn<(name: string) => { value: string } | undefined>();

jest.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => cookieGet(name) }),
}));

jest.mock('../reviewer/client-view', () => ({
  __esModule: true,
  default: () => <div data-testid="reviewer-dashboard-fetch-error" />,
}));
jest.mock('../coordinator/client-view', () => ({
  __esModule: true,
  default: () => <div data-testid="inspect-by" />,
}));
jest.mock('../audits/client-view', () => ({
  __esModule: true,
  default: () => <div data-testid="auditor-landing-existing" />,
}));
jest.mock('../certification-decisions/client-view', () => ({
  __esModule: true,
  default: () => <div data-testid="final-approval-fetch-error" />,
}));

import ReviewerPage from '../reviewer/page';
import CoordinatorPage from '../coordinator/page';
import AuditsPage from '../audits/page';
import CertificationDecisionsPage from '../certification-decisions/page';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function mockRole(role: string, dashboardPath: string, data: unknown) {
  cookieGet.mockReturnValue({ value: 'token-1' });
  (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
    if (String(url).includes('/auth/provider/me')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { firstName: 'Ann', canonicalRole: role, role } }),
      };
    }
    if (String(url).includes(dashboardPath)) {
      return { ok: true, status: 200, json: async () => ({ success: true, data }) };
    }
    return { ok: false, status: 404, json: async () => ({ success: false }) };
  });
}

describe('live role landing pages render the role workspace', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    cookieGet.mockReset();
    global.fetch = jest.fn() as typeof fetch;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    if (root) act(() => root?.unmount());
    container?.remove();
    container = null;
    root = null;
  });

  async function render(ui: React.ReactNode) {
    act(() => {
      root!.render(ui);
    });
  }

  it('document_reviewer sees the reviewer workspace on /provider/reviewer', async () => {
    mockRole('document_reviewer', '/reviewer/dashboard', {
      queues: { pendingReview: { items: [] }, awaitingRevision: { items: [] }, approvedWaitingPhase2: { items: [] } },
      kpi: { pending: 0, dueIn48h: 0, overdueOrExpired: 0, reviewedToday: 0 },
    });
    await render(await ReviewerPage());
    expect(container!.querySelector('[data-testid="workspace-shell"]')).not.toBeNull();
    expect(container!.textContent).toContain('พื้นที่ทำงานผู้ตรวจเอกสาร');
    expect(container!.querySelector('[data-testid="reviewer-dashboard-fetch-error"]')).not.toBeNull();
    expect(container!.querySelector('[data-testid="workspace-approval-actions"]')).toBeNull();
  });

  it('dispatcher sees the scheduler workspace on /provider/coordinator', async () => {
    mockRole('dispatcher', '/scheduler/dashboard', {
      queues: {
        readyForReview: { items: [] },
        readyToSchedule: { items: [] },
        scheduledUpcoming: { items: [] },
        reinspectionRequired: { items: [] },
        awaitingApplicant: { items: [] },
      },
      kpi: { pendingScheduling: 0, scheduledToday: 0, scheduledThisWeek: 0, overdue: 0 },
    });
    await render(await CoordinatorPage());
    expect(container!.querySelector('[data-testid="workspace-shell"]')).not.toBeNull();
    expect(container!.textContent).toContain('พื้นที่ทำงานผู้จัดตาราง');
    expect(container!.querySelector('[data-testid="inspect-by"]')).not.toBeNull();
  });

  it('field_inspector sees the auditor workspace on /provider/audits and no approval actions', async () => {
    mockRole('field_inspector', '/auditor/dashboard', {
      queues: { todayUpcoming: { items: [] }, inProgress: { items: [] }, followUps: { items: [] } },
      kpi: { pendingResults: 0, auditedToday: 0, scheduledThisWeek: 0, overdue: 0 },
    });
    await render(await AuditsPage());
    expect(container!.querySelector('[data-testid="workspace-shell"]')).not.toBeNull();
    expect(container!.textContent).toContain('พื้นที่ทำงานผู้ตรวจประเมิน');
    expect(container!.querySelector('[data-testid="workspace-approval-actions"]')).toBeNull();
    expect(container!.querySelector('[data-testid="auditor-landing-existing"]')).not.toBeNull();
  });

  it('certificate_approver sees the approver workspace on /provider/certification-decisions', async () => {
    mockRole('certificate_approver', '/final-approval-queue', { total: 0, items: [] });
    await render(await CertificationDecisionsPage());
    expect(container!.querySelector('[data-testid="workspace-shell"]')).not.toBeNull();
    expect(container!.textContent).toContain('พื้นที่ทำงานผู้อนุมัติใบรับรอง');
    expect(container!.querySelector('[data-testid="workspace-approval-actions"]')).not.toBeNull();
    expect(container!.querySelector('[data-testid="final-approval-fetch-error"]')).not.toBeNull();
  });
});
