'use strict';

/**
 * Phase 0 pin: ISO/IEC 17065 §7.6 separation of evaluation and certification
 * decision. The evaluator (auditorId) must not be the decider recorded as
 * headAuditorId.
 */

const {
    certificationDecisionRefusal,
    CERT_DECISION_REFUSALS,
} = require('../../services/certification-decision-separation');
const workflowTransitionService = require('../../services/workflow-transition-service');

function passedApplication(overrides = {}) {
    return {
        status: 'AUDIT_PASSED',
        formData: {},
        workflowHistory: [],
        auditorId: 'AUD-1',
        headAuditorId: null,
        ...overrides,
    };
}

describe('ISO/IEC 17065 §7.6 auditorId !== headAuditorId', () => {
    test('the evaluator cannot decide certification for the same application', () => {
        expect(certificationDecisionRefusal({
            application: passedApplication(),
            actorId: 'AUD-1',
            actorRole: 'certificate_approver',
        })).toBe(CERT_DECISION_REFUSALS.EVALUATOR_CANNOT_DECIDE);
    });

    test('a different officer may decide, and the recorded headAuditorId differs from auditorId', () => {
        const application = passedApplication();
        expect(certificationDecisionRefusal({
            application,
            actorId: 'HEAD-9',
            actorRole: 'certificate_approver',
        })).toBeNull();

        const transition = workflowTransitionService.buildTransitionUpdate({
            application,
            toState: 'APPROVED',
            actorId: 'HEAD-9',
            actorRole: 'certificate_approver',
            comment: 'ตรวจครบถ้วน อนุมัติ',
        });

        expect(transition.nextState).toBe('APPROVED');
        expect(transition.updateData.headAuditorId).toBe('HEAD-9');
        expect(transition.updateData.headAuditorId).not.toBe(application.auditorId);
    });

    test('approval is refused when the same person is both auditorId and the acting head', () => {
        expect(() => workflowTransitionService.buildTransitionUpdate({
            application: passedApplication({ auditorId: 'SAME-1' }),
            toState: 'APPROVED',
            actorId: 'SAME-1',
            actorRole: 'certificate_approver',
            comment: 'ตรวจครบถ้วน อนุมัติ',
        })).toThrow(new RegExp(CERT_DECISION_REFUSALS.EVALUATOR_CANNOT_DECIDE));
    });
});
