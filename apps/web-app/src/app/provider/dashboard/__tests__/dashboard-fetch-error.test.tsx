/**
 * X2-FIX-C / H-6 — /provider/dashboard silent-fetch-error regression guard.
 * The RSC dashboard maps a failed source into RoleWorkspaceShell, which still
 * renders data-testid="dashboard-fetch-error" and a retry CTA.
 */

import * as React from 'react';
import { describe, expect, it, beforeEach, afterEach } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { RoleWorkspaceShell } from '@/components/workspace/role-workspace-shell';
import { emptyWorkspaceModel } from '@/lib/workspace/map-workspace-data';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('[X2-FIX-C / H-6] /provider/dashboard — silent fetch error', () => {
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

  it('renders the rose error card when the dashboard fetch rejects', () => {
    act(() => {
      root!.render(<RoleWorkspaceShell model={emptyWorkspaceModel('legacy_unrouted_staff', 'Alice', 'network outage')} />);
    });
    const errCard = container!.querySelector('[data-testid="dashboard-fetch-error"]');
    expect(errCard).not.toBeNull();
    expect(errCard!.textContent).toContain('network outage');
    expect(errCard!.textContent).toContain('ลองอีกครั้ง');
  });

  it('renders the error card when every endpoint returns success=false', () => {
    act(() => {
      root!.render(
        <RoleWorkspaceShell model={emptyWorkspaceModel('legacy_unrouted_staff', 'Bob', 'Unable to load dashboard data')} />,
      );
    });
    const errCard = container!.querySelector('[data-testid="dashboard-fetch-error"]');
    expect(errCard).not.toBeNull();
    expect(errCard!.textContent).toContain('Unable to load dashboard data');
    expect(errCard!.textContent).toContain('ลองอีกครั้ง');
  });
});
