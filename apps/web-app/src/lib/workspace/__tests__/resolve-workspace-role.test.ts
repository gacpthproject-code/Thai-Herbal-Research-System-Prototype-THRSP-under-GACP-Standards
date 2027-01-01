import { describe, expect, it } from '@jest/globals';
import {
  canSeeCertificationApprovalActions,
  canSeeDocumentReviewActions,
  canSeeDtamAdminWidgets,
  resolveWorkspaceRole,
  roleWorkspaceConfig,
  visibleNavForRole,
} from '../resolve-workspace-role';

describe('workspace role resolution is fail-closed', () => {
  it.each([
    ['document_reviewer', 'reviewer'],
    ['dispatcher', 'scheduler'],
    ['field_inspector', 'auditor'],
    ['head_auditor', 'head_auditor'],
    ['certificate_approver', 'approver'],
    ['system_admin_dtam', 'system_admin_dtam'],
  ] as const)('maps %s to %s', (input, expected) => {
    expect(resolveWorkspaceRole(input)).toBe(expected);
  });

  it.each([
    'system_admin_platform',
    'finance_officer_dtam',
    'finance_officer_platform',
    'health',
    'legacy_unrouted_staff',
    '',
    null,
    undefined,
    'ADMIN',
  ])('returns null for unknown or non-workspace role %s', (input) => {
    expect(resolveWorkspaceRole(input)).toBeNull();
  });

  it('never grants DTAM admin widgets to unknown roles or system_admin_platform', () => {
    for (const role of ['system_admin_platform', 'unknown', 'field_inspector', 'document_reviewer', null]) {
      expect(canSeeDtamAdminWidgets(resolveWorkspaceRole(role))).toBe(false);
      const hrefs = visibleNavForRole(role).map((item) => item.href);
      expect(hrefs).not.toContain('/provider/datasets');
      expect(hrefs).not.toContain('/admin/users');
      expect(hrefs).not.toContain('/admin/settings');
      expect(hrefs).not.toContain('/provider/management');
    }
  });

  it('grants DTAM admin widgets only to system_admin_dtam', () => {
    expect(canSeeDtamAdminWidgets('system_admin_dtam')).toBe(true);
    const hrefs = visibleNavForRole('system_admin_dtam').map((item) => item.href);
    expect(hrefs).toContain('/provider/datasets');
    expect(hrefs).toContain('/admin/users');
  });
});

describe('ISO/IEC 17065 §7.6 separation of duties', () => {
  it('auditors never receive final certification approval actions', () => {
    for (const role of ['auditor', 'head_auditor'] as const) {
      const config = roleWorkspaceConfig(role);
      expect(config.showCertificationApprovalActions).toBe(false);
      expect(config.tasks.some((task) => task.kind === 'approve')).toBe(false);
      expect(config.nav.map((item) => item.href)).not.toContain('/provider/certification-decisions');
    }
    expect(canSeeCertificationApprovalActions('auditor')).toBe(false);
    expect(canSeeCertificationApprovalActions('head_auditor')).toBe(false);
  });

  it('keeps reviewer and approver duties separated', () => {
    const reviewer = roleWorkspaceConfig('reviewer');
    const approver = roleWorkspaceConfig('approver');

    expect(reviewer.showDocumentReviewActions).toBe(true);
    expect(reviewer.showCertificationApprovalActions).toBe(false);
    expect(reviewer.tasks.some((task) => task.kind === 'approve')).toBe(false);
    expect(reviewer.nav.map((item) => item.href)).not.toContain('/provider/certification-decisions');

    expect(approver.showCertificationApprovalActions).toBe(true);
    expect(approver.showDocumentReviewActions).toBe(false);
    expect(approver.tasks.some((task) => task.kind === 'review')).toBe(false);
    expect(approver.nav.map((item) => item.href)).not.toContain('/provider/reviewer');

    expect(canSeeDocumentReviewActions('approver')).toBe(false);
    expect(canSeeCertificationApprovalActions('reviewer')).toBe(false);
  });
});
