/**
 * X4-FIX-C / M-1 — split-finance dashboard auto-route.
 * Invokes the real RSC page and asserts redirect() after /me resolves.
 */

import { beforeEach, describe, expect, it, jest } from '@jest/globals';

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

function mockMe(role: string) {
  cookieGet.mockReturnValue({ value: 'token-1' });
  (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
    if (String(url).includes('/auth/provider/me')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { firstName: 'Ann', canonicalRole: role, role } }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ success: true, data: { applications: [] } }) };
  });
}

describe('[X4-FIX-C / M-1] /provider/dashboard — split-finance auto-route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    cookieGet.mockReset();
    global.fetch = jest.fn() as typeof fetch;
  });

  it.each(['finance_officer_dtam', 'finance_officer_platform'])(
    '%s auto-routes to the one /provider/accounting landing',
    async (role) => {
      mockMe(role);
      await expect(ProviderDashboardPage()).rejects.toThrow('REDIRECT:/provider/accounting');
      expect(redirectMock).toHaveBeenCalledWith('/provider/accounting');
    },
  );

  it('DOCUMENT_REVIEWER auto-routes to its dedicated /provider/reviewer landing', async () => {
    mockMe('document_reviewer');
    await expect(ProviderDashboardPage()).rejects.toThrow('REDIRECT:/provider/reviewer');
    expect(redirectMock).toHaveBeenCalledWith('/provider/reviewer');
  });

  it('ผู้ดูแลระบบอยู่หน้ารวม ไม่ถูกพาไปหน้าของฝั่งใดฝั่งหนึ่ง', async () => {
    mockMe('system_admin_dtam');
    await expect(ProviderDashboardPage()).rejects.toThrow(/REDIRECT:/);
    expect(redirectMock).not.toHaveBeenCalledWith('/provider/accounting');
  });

  it('SCHEDULER still routes to /provider/coordinator (regression guard)', async () => {
    mockMe('dispatcher');
    await expect(ProviderDashboardPage()).rejects.toThrow('REDIRECT:/provider/coordinator');
    expect(redirectMock).toHaveBeenCalledWith('/provider/coordinator');
  });

  it('redirects to login when the provider cookie is missing', async () => {
    cookieGet.mockReturnValue(undefined);
    await expect(ProviderDashboardPage()).rejects.toThrow('REDIRECT:/auth/provider/login');
    expect(redirectMock).toHaveBeenCalledWith('/auth/provider/login');
  });
});
