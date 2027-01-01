import * as React from 'react';
import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { RoleWorkspaceShell } from '../role-workspace-shell';
import { emptyWorkspaceModel, mapWorkspacePayload } from '@/lib/workspace/map-workspace-data';
import { roleWorkspaceConfig } from '@/lib/workspace/resolve-workspace-role';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('RoleWorkspaceShell', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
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

  function render(model: ReturnType<typeof emptyWorkspaceModel>) {
    act(() => {
      root!.render(<RoleWorkspaceShell model={model} />);
    });
  }

  it('shows the fetch-error card and retry label', () => {
    render(emptyWorkspaceModel('legacy_unrouted_staff', 'Alice', 'network outage'));
    const card = container!.querySelector('[data-testid="dashboard-fetch-error"]');
    expect(card).not.toBeNull();
    expect(card!.textContent).toContain('network outage');
    expect(card!.textContent).toContain('ลองอีกครั้ง');
  });

  it('hides DTAM admin widgets for system_admin_platform and auditors', () => {
    render(emptyWorkspaceModel('system_admin_platform', 'Pat', null));
    expect(container!.querySelector('[data-testid="workspace-dtam-admin"]')).toBeNull();
    expect(container!.textContent).not.toContain('ส่งออกคลังข้อมูล');

    const auditor = emptyWorkspaceModel('field_inspector', 'Aud', null);
    auditor.config = roleWorkspaceConfig('auditor');
    auditor.tasks = auditor.config.tasks;
    render(auditor);
    expect(container!.querySelector('[data-testid="workspace-dtam-admin"]')).toBeNull();
    expect(container!.querySelector('[data-testid="workspace-approval-actions"]')).toBeNull();
  });

  it('shows approval actions only for the approver', () => {
    const reviewer = mapWorkspacePayload('document_reviewer', 'Rev', {
      queues: { pendingReview: { items: [] }, awaitingRevision: { items: [] }, approvedWaitingPhase2: { items: [] } },
      kpi: { pending: 0, dueIn48h: 0, overdueOrExpired: 0, reviewedToday: 0 },
    });
    render(reviewer);
    expect(container!.querySelector('[data-testid="workspace-approval-actions"]')).toBeNull();

    const approver = mapWorkspacePayload('certificate_approver', 'App', { total: 0, items: [] });
    render(approver);
    expect(container!.querySelector('[data-testid="workspace-approval-actions"]')).not.toBeNull();
  });

  it('shows DTAM admin widgets for system_admin_dtam', () => {
    const admin = mapWorkspacePayload('system_admin_dtam', 'Dee', {
      kpi: { total: 1, certified: 0, inReview: 1, auditPhase: 0, unassigned: 0, slaBreach: 0 },
      timeline: [],
    });
    render(admin);
    expect(container!.querySelector('[data-testid="workspace-dtam-admin"]')).not.toBeNull();
  });
});
