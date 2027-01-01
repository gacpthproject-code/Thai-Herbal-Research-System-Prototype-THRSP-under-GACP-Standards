import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const cookieGet = jest.fn<(name: string) => { value: string } | undefined>();

jest.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => cookieGet(name) }),
}));

import { loadStaffWorkspace } from '../load-workspace';

describe('loadStaffWorkspace', () => {
  beforeEach(() => {
    cookieGet.mockReset();
    global.fetch = jest.fn() as typeof fetch;
  });

  it('returns unauthenticated when the provider cookie is missing', async () => {
    cookieGet.mockReturnValue(undefined);
    await expect(loadStaffWorkspace()).resolves.toEqual({ kind: 'unauthenticated' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('returns unauthenticated when /me fails', async () => {
    cookieGet.mockReturnValue({ value: 'token-1' });
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ success: false, error: 'unauthorized' }),
    });
    await expect(loadStaffWorkspace()).resolves.toEqual({ kind: 'unauthenticated' });
  });

  it('returns a fetch-error model when the dashboard request fails', async () => {
    cookieGet.mockReturnValue({ value: 'token-1' });
    (global.fetch as jest.Mock)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          data: { firstName: 'Ann', canonicalRole: 'legacy_unrouted_staff', role: 'legacy_unrouted_staff' },
        }),
      })
      .mockRejectedValueOnce(new Error('network outage'));

    const loaded = await loadStaffWorkspace();
    expect(loaded.kind).toBe('ready');
    if (loaded.kind !== 'ready') return;
    expect(loaded.model.fetchError).toBe('network outage');
    expect(loaded.model.queue).toEqual([]);
  });
});
