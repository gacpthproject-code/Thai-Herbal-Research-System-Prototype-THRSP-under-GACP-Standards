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
  usePathname: () => '/admin/dashboard',
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => cookieGet(name) }),
}));

import AdminDashboardPage from '../page';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ADMIN_PAYLOAD = {
  kpi: {
    total: 10,
    certified: 2,
    inReview: 3,
    auditPhase: 1,
    unassigned: 4,
    pendingPayment: 5,
    newToday: 6,
    slaBreach: 7,
  },
  revenue: { last30Days: 12000, today: 800 },
  auditors: [{ id: 'a1', name: 'ผู้ตรวจ ก', role: 'field_inspector', active: 1, capacity: 4, utilization: 25, availability: 'AVAILABLE' }],
  timeline: [{ id: 'app-1', applicationNumber: 'APP-1', status: 'SUBMITTED', applicantName: 'สมชาย', updatedAt: '2026-09-17T00:00:00.000Z' }],
  statusBreakdown: { SUBMITTED: 3, CERTIFIED: 2 },
};

describe('/admin/dashboard RSC page', () => {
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
  });

  it('renders the original admin cards, revenue, workload, breakdown, and tool links', async () => {
    (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
      if (String(url).includes('/auth/provider/me')) {
        return { ok: true, status: 200, json: async () => ({ success: true, data: { canonicalRole: 'system_admin_dtam', role: 'system_admin_dtam' } }) };
      }
      return { ok: true, status: 200, json: async () => ({ success: true, data: ADMIN_PAYLOAD }) };
    });

    const ui = await AdminDashboardPage();
    act(() => {
      root!.render(ui);
    });

    expect(container!.textContent).toContain('รายได้ 30 วัน');
    expect(container!.textContent).toContain('รายได้วันนี้');
    expect(container!.textContent).toContain('รอชำระเงิน');
    expect(container!.textContent).toContain('ใหม่วันนี้');
    expect(container!.textContent).toContain('ภาระงานผู้ตรวจ');
    expect(container!.textContent).toContain('สถานะคำขอ');
    for (const label of ['ศูนย์จัดสรรงาน', 'จัดการผู้ใช้', 'รายการคำขอทั้งหมด', 'ใบรับรอง', 'ระบบบัญชี', 'รายงาน', 'ตรวจสอบย้อนกลับฟาร์ม']) {
      expect(container!.textContent).toContain(label);
    }
  });

  it('redirects non-dtam roles away from the admin dashboard', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { canonicalRole: 'document_reviewer', role: 'document_reviewer' } }),
    });
    await expect(AdminDashboardPage()).rejects.toThrow('REDIRECT:/provider/reviewer');
    expect(redirectMock).toHaveBeenCalledWith('/provider/reviewer');
  });

  it.each([
    ['field_inspector', '/provider/audits'],
    ['certificate_approver', '/provider/certification-decisions'],
    ['system_admin_platform', '/admin/organizations'],
  ] as const)('redirects %s away from the admin dashboard', async (role, landing) => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { canonicalRole: role, role } }),
    });
    await expect(AdminDashboardPage()).rejects.toThrow(`REDIRECT:${landing}`);
    expect(redirectMock).toHaveBeenCalledWith(landing);
  });

  it('redirects to login when the provider cookie is missing', async () => {
    cookieGet.mockReturnValue(undefined);
    await expect(AdminDashboardPage()).rejects.toThrow('REDIRECT:/auth/provider/login');
    expect(redirectMock).toHaveBeenCalledWith('/auth/provider/login');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('redirects to login when /me fails', async () => {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ success: false }),
    });
    await expect(AdminDashboardPage()).rejects.toThrow('REDIRECT:/auth/provider/login');
  });

  it('shows the original connection error when the backend is unreachable', async () => {
    (global.fetch as jest.Mock).mockImplementation(async (url: string) => {
      if (String(url).includes('/auth/provider/me')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ success: true, data: { canonicalRole: 'system_admin_dtam', role: 'system_admin_dtam' } }),
        };
      }
      throw new Error('network error');
    });

    const ui = await AdminDashboardPage();
    act(() => {
      root!.render(ui);
    });

    expect(container!.textContent).toContain('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    expect(container!.textContent).not.toContain('network error');
  });
});
