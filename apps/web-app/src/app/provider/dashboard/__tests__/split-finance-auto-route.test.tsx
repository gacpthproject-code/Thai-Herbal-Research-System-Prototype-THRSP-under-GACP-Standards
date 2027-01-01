/**
 * X4-FIX-C / M-1 — split-finance dashboard auto-route.
 * The RSC dashboard uses providerLandingPath, the same source the previous
 * client page used after /auth/provider/me resolved.
 */

import { describe, expect, it } from '@jest/globals';
import { providerLandingPath } from '@/lib/provider-role-config';

describe('[X4-FIX-C / M-1] /provider/dashboard — split-finance auto-route', () => {
  it.each(['finance_officer_dtam', 'finance_officer_platform'])(
    '%s auto-routes to the one /provider/accounting landing',
    (role) => {
      expect(providerLandingPath(role)).toBe('/provider/accounting');
    },
  );

  it('DOCUMENT_REVIEWER auto-routes to its dedicated /provider/reviewer landing', () => {
    expect(providerLandingPath('document_reviewer')).toBe('/provider/reviewer');
  });

  it('ผู้ดูแลระบบอยู่หน้ารวม ไม่ถูกพาไปหน้าของฝั่งใดฝั่งหนึ่ง', () => {
    expect(providerLandingPath('system_admin_dtam')).not.toBe('/provider/accounting');
  });

  it('SCHEDULER still routes to /provider/coordinator (regression guard)', () => {
    expect(providerLandingPath('dispatcher')).toBe('/provider/coordinator');
  });
});
