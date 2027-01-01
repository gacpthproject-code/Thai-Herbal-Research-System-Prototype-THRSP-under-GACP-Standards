import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const cookieGet = jest.fn<(name: string) => { value: string } | undefined>();
const APP_NUMBER = 'APP-2026-00011';

jest.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => cookieGet(name) }),
}));

jest.mock('../../components/provider-layout', () => {
  const Passthrough = ({ children }: { children: React.ReactNode }) => <>{children}</>;
  Passthrough.displayName = 'MockProviderLayout';
  return { __esModule: true, default: Passthrough };
});

const mockApiGet = jest.fn<(url: string) => Promise<unknown>>();
jest.mock('@/lib/api/api-client', () => ({
  apiClient: { get: (url: string) => mockApiGet(url) },
  api: { get: (url: string) => mockApiGet(url) },
}));

import AuditsPage from '../page';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const FIXTURE_ITEM = {
  id: 'app-11',
  applicationId: 'app-11',
  applicationNumber: APP_NUMBER,
  applicantName: 'มานพ ปลูกดี',
  status: 'AUDIT_CONFIRMED',
  workflowState: 'AUDIT_CONFIRMED',
  phase2Paid: true,
  receiptIssued: true,
  scheduledDate: '2026-09-20T02:00:00.000Z',
  mapLink: null,
  location: null,
  canStartInspection: true,
  canSubmitDecision: true,
  isMinorFollowup: false,
  hasOpenMajorFinding: false,
};

const AUDITOR_DASHBOARD = {
  queues: {
    todayUpcoming: { total: 1, items: [FIXTURE_ITEM] },
    inProgress: { total: 0, items: [] },
    followUps: { total: 0, items: [] },
  },
  calendar: { events: [] },
  kpi: {
    auditedToday: 0,
    scheduledThisWeek: 1,
    pendingResults: 0,
    minorFollowups: 0,
    majorTriggers: 0,
    overdue: 0,
  },
};

function getAllByText(container: HTMLElement, text: string): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>('*')).filter((element) => {
    if ((element.textContent || '').trim() !== text) return false;
    return !Array.from(element.children).some((child) => (child.textContent || '').trim() === text);
  });
}

describe('/provider/audits application number uniqueness', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    cookieGet.mockReset();
    cookieGet.mockReturnValue({ value: 'token-1' });
    mockApiGet.mockReset();
    mockApiGet.mockResolvedValue({ success: true, data: AUDITOR_DASHBOARD });
    global.fetch = jest.fn(async (url: string) => {
      if (String(url).includes('/auth/provider/me')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: { firstName: 'Ann', canonicalRole: 'field_inspector', role: 'field_inspector' },
          }),
        };
      }
      if (String(url).includes('/auditor/dashboard')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: AUDITOR_DASHBOARD }),
        };
      }
      return { ok: false, status: 404, json: async () => ({ success: false }) };
    }) as typeof fetch;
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

  it('renders each application number only once', async () => {
    const ui = await AuditsPage();
    await act(async () => {
      root!.render(ui);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container!.querySelector('[data-testid="workspace-shell"]')).not.toBeNull();
    expect(getAllByText(container!, APP_NUMBER)).toHaveLength(1);
  });
});
