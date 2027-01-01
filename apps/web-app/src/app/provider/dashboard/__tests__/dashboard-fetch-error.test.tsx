/**
 * X2-FIX-C / H-6 — /provider/dashboard silent-fetch-error regression guard.
 * Invokes the real RSC page with mocked cookies/fetch and renders the result.
 */

import * as React from 'react';
import { beforeEach, afterEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const redirectMock = jest.fn<(url: string) => never>((url) => {
  throw new Error(`REDIRECT:${url}`);
});
const cookieGet = jest.fn<(name: string) => { value: string } | undefined>();

jest.mock('next/navigation', () => ({
  redirect: (url: string) => redirectMock(url),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn(), back: jest.fn(), forward: jest.fn(), prefetch: jest.fn() }),
  usePathname: () => '/provider/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => cookieGet(name) }),
}));

jest.mock('../../components/provider-layout', () => {
  const Passthrough = ({ children }: { children: React.ReactNode }) => <>{children}</>;
  Passthrough.displayName = 'MockProviderLayout';
  return { __esModule: true, default: Passthrough };
});

import ProviderDashboardPage from '../page';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe('[X2-FIX-C / H-6] /provider/dashboard — silent fetch error', () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  beforeEach(() => {
    redirectMock.mockClear();
    cookieGet.mockReset();
    cookieGet.mockReturnValue({ value: 'token-1' });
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

  async function renderPage() {
    const ui = await ProviderDashboardPage();
    act(() => {
      root!.render(ui);
    });
  }

  it('renders the rose error card when the dashboard fetch rejects', async () => {
    (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
      if (String(url).includes('/auth/provider/me')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: { firstName: 'Alice', canonicalRole: 'legacy_unrouted_staff', role: 'legacy_unrouted_staff' },
          }),
        };
      }
      throw new Error('network outage');
    });

    await renderPage();
    const errCard = container!.querySelector('[data-testid="dashboard-fetch-error"]');
    expect(errCard).not.toBeNull();
    expect(errCard!.textContent).toContain('network outage');
    expect(errCard!.textContent).toContain('ลองอีกครั้ง');
  });

  it('renders the error card when every endpoint returns success=false', async () => {
    (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
      if (String(url).includes('/auth/provider/me')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            success: true,
            data: { firstName: 'Bob', canonicalRole: 'legacy_unrouted_staff', role: 'legacy_unrouted_staff' },
          }),
        };
      }
      return { ok: false, status: 503, json: async () => ({ success: false, error: 'Unable to load dashboard data' }) };
    });

    await renderPage();
    const errCard = container!.querySelector('[data-testid="dashboard-fetch-error"]');
    expect(errCard).not.toBeNull();
    expect(errCard!.textContent).toContain('Unable to load dashboard data');
    expect(errCard!.textContent).toContain('ลองอีกครั้ง');
  });

  it('redirects to login when /me fails', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ success: false, error: 'unauthorized' }),
    });
    await expect(ProviderDashboardPage()).rejects.toThrow('REDIRECT:/auth/provider/login');
    expect(redirectMock).toHaveBeenCalledWith('/auth/provider/login');
  });
});
