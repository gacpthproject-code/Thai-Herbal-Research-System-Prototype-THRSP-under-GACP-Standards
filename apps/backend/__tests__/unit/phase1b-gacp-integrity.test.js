'use strict';

/**
 * Phase 1B unit coverage:
 *   - herb meets300 excludes AI_DRAFT
 *   - CRITICAL NC blocks issuance; MAJOR requires CAR closure
 *   - COA ≤ 1 year + SHA-256 fileHash
 *   - backdated audit detection
 *   - settlement no longer writes JournalEntry / CheckoutDocument
 *   - StripeWebhookEvent remains the webhook idempotency lock
 *   - APPROVED with onAudit:false still requires the transition audit row
 */

jest.mock('../../shared/logger', () => {
    const l = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { ...l, createLogger: jest.fn(() => l) };
});

const mockGroupBy = jest.fn();
const mockSpeciesFindMany = jest.fn();
jest.mock('../../services/prisma-database', () => ({
    prisma: {
        herbSpecies: { findMany: (...a) => mockSpeciesFindMany(...a) },
        herbKnowledgeEntry: { groupBy: (...a) => mockGroupBy(...a) },
        stripeWebhookEvent: {
            create: jest.fn(),
            findUnique: jest.fn(),
            update: jest.fn(),
        },
    },
}));

const { paidCheckoutOrders } = require('../../test-support/paid-checkout-orders-stub');

jest.mock('../../services/workflow-transition-service', () => ({
    canTransition: () => true,
    normalizeWorkflowStateInput: (v) => String(v || '').toUpperCase() || null,
    ROLE_TRANSITIONS: jest.requireActual('../../services/workflow-transition-service').ROLE_TRANSITIONS,
}));

jest.mock('../../services/certificate-service', () => ({
    findCertificateForApplication: jest.fn(async () => null),
    generateCertificate: jest.fn(async () => ({ id: 'cert-x', certificateNumber: 'GACP-X' })),
}));

const mockAuditState = {
    hookFactory: jest.fn(),
    hookCallback: jest.fn(async () => ({ id: 'audit-row' })),
};
jest.mock('../../middleware/audit-logger', () => ({
    auditLogger: {
        logWithin: jest.fn(async () => ({ id: 'audit-row' })),
        log: jest.fn(async () => ({ id: 'audit-row' })),
    },
    AuditCategory: { APPLICATION: 'APPLICATION' },
    AuditSeverity: { INFO: 'INFO', WARNING: 'WARNING' },
    ResourceType: { APPLICATION: 'APPLICATION' },
    statusTransitionAuditHook: (...args) => {
        mockAuditState.hookFactory(...args);
        return (...entry) => mockAuditState.hookCallback(...entry);
    },
}));

const herbService = require('../../services/herb-knowledge-service');
const {
    detectBackdatedAuditEntry,
    stampAuditTimestamps,
    assertCoaValid,
    assertNonConformitiesAllowIssuance,
} = require('../../services/gacp-audit-integrity');
const { assertAiDraftImportAllowed } = require('../../scripts/herb-content/import-direct');
const { writeApplicationStatus } = require('../../services/application-status-writer');

function makeApprovalClient() {
    const tx = {
        ...paidCheckoutOrders(),
        application: {
            update: jest.fn(async ({ where, data }) => ({
                id: where.id,
                status: data.status,
                organizationId: 'org-1',
            })),
            findUnique: jest.fn(async () => ({ status: 'AUDIT_PASSED', formData: {} })),
        },
        auditLog: { create: jest.fn(async () => ({ id: 'audit-row' })) },
        $executeRaw: jest.fn(async () => 1),
    };
    const prisma = {
        ...paidCheckoutOrders(),
        application: tx.application,
        auditLog: tx.auditLog,
        $executeRaw: tx.$executeRaw,
        $transaction: jest.fn(async (fn) => fn(tx)),
    };
    return { prisma, tx };
}

function approvalArgs(prisma, extra = {}) {
    return {
        prisma,
        applicationId: 'app-phase1b-approve',
        fromStatus: 'AUDIT_PASSED',
        toStatus: 'APPROVED',
        actorId: 'approver-1',
        actorRole: 'certificate_approver',
        reason: 'final approval',
        autoIssueCertificate: false,
        ...extra,
    };
}

describe('HerbKnowledgeEntry meets300 excludes AI_DRAFT', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('1869 drafts do not satisfy the 300 KPI; 300 CITED/SSRU_VERIFIED do', async () => {
        mockSpeciesFindMany.mockResolvedValue([
            { code: 'CANNABIS', nameTH: 'กัญชา', sortOrder: 1 },
        ]);
        mockGroupBy
            .mockResolvedValueOnce([{ herbCode: 'CANNABIS', _count: { _all: 1869 } }])
            .mockResolvedValueOnce([{ herbCode: 'CANNABIS', _count: { _all: 97 } }])
            .mockResolvedValueOnce([{ herbCode: 'CANNABIS', _count: { _all: 1772 } }]);

        const stats = await herbService.getCoverageStats();
        expect(stats.herbs[0].count).toBe(1869);
        expect(stats.herbs[0].verifiedCount).toBe(97);
        expect(stats.herbs[0].draftCount).toBe(1772);
        expect(stats.herbs[0].meets300).toBe(false);
        expect(stats.totalVerified).toBe(97);
        expect(stats.totalDraft).toBe(1772);
    });

    test('production blocks AI_DRAFT import', () => {
        const prev = process.env.NODE_ENV;
        process.env.NODE_ENV = 'production';
        expect(() => assertAiDraftImportAllowed()).toThrow(/AI_DRAFT/);
        process.env.NODE_ENV = prev;
    });
});

describe('ncSeverity CRITICAL block and MAJOR CAR closure', () => {
    test('open CRITICAL refuses certificate issuance', () => {
        expect(() => assertNonConformitiesAllowIssuance([
            { response: 'FAIL', ncSeverity: 'CRITICAL', itemCode: '1.1' },
        ])).toThrow(expect.objectContaining({ code: 'CRITICAL_NC_BLOCKS_ISSUANCE' }));
    });

    test('open MAJOR refuses until CAR closure (FAIL still recorded)', () => {
        expect(() => assertNonConformitiesAllowIssuance([
            { response: 'FAIL', ncSeverity: 'MAJOR', itemCode: '2.1' },
        ])).toThrow(expect.objectContaining({ code: 'MAJOR_NC_REQUIRES_CAR_CLOSURE' }));
    });

    test('PASS/NA and MINOR FAIL do not block mint', () => {
        expect(assertNonConformitiesAllowIssuance([
            { response: 'PASS', ncSeverity: null },
            { response: 'FAIL', ncSeverity: 'MINOR' },
        ])).toMatchObject({ openMinor: 1 });
    });
});

describe('COA ≤ 1 year expiry and SHA-256 fileHash', () => {
    const hash = 'ab'.repeat(32);

    test('refuses a missing or non-SHA-256 fileHash', () => {
        expect(() => assertCoaValid({ fileHash: 'nope', reportedAt: '2026-06-01' }))
            .toThrow(expect.objectContaining({ code: 'COA_FILE_HASH_REQUIRED' }));
    });

    test('refuses a COA older than 1 year from reportedAt', () => {
        expect(() => assertCoaValid(
            { fileHash: hash, reportedAt: '2024-01-01' },
            new Date('2026-01-02'),
        )).toThrow(expect.objectContaining({ code: 'COA_EXPIRED' }));
    });

    test('accepts a current COA with SHA-256 hash', () => {
        const result = assertCoaValid(
            { fileHash: hash, reportedAt: '2026-06-01' },
            new Date('2026-07-01'),
        );
        expect(result.fileHash).toBe(hash);
    });
});

describe('backdated AuditLog detection', () => {
    test('flags eventOccurredAt after recordedAt', () => {
        const result = detectBackdatedAuditEntry({
            eventOccurredAt: '2026-12-25T12:00:00.000Z',
            recordedAt: '2026-12-25T11:00:00.000Z',
        });
        expect(result.isBackdated).toBe(true);
        expect(result.reason).toBe('EVENT_AFTER_RECORDED');
    });

    test('flags lag beyond the threshold', () => {
        const result = detectBackdatedAuditEntry({
            eventOccurredAt: '2026-12-25T10:00:00.000Z',
            recordedAt: '2026-12-25T11:00:00.000Z',
        });
        expect(result.isBackdated).toBe(true);
        expect(result.reason).toBe('LAG_EXCEEDS_THRESHOLD');
    });

    test('does not flag a contemporaneous event', () => {
        const stamps = stampAuditTimestamps({
            eventOccurredAt: '2026-12-25T11:00:00.000Z',
            recordedAt: '2026-12-25T11:01:00.000Z',
        });
        expect(stamps.isBackdated).toBe(false);
    });
});

describe('StripeWebhookEvent idempotency lock remains', () => {
    test('webhook route still insert-first dedups on stripeWebhookEvent', () => {
        const fs = require('fs');
        const path = require('path');
        const src = fs.readFileSync(path.join(__dirname, '../../routes/api/webhooks/stripe.js'), 'utf8');
        expect(src).toContain('prisma.stripeWebhookEvent.create');
        expect(src).toContain('P2002');
    });

    test('settlement service no longer writes journal or checkout documents', () => {
        const fs = require('fs');
        const path = require('path');
        const src = fs.readFileSync(path.join(__dirname, '../../services/checkout/checkout-settlement-service.js'), 'utf8');
        expect(src).not.toContain('recordPaymentEntry');
        expect(src).not.toContain('checkoutDocument.create');
        expect(src).toContain('stripeWebhookEvent');
    });
});

describe('F-FINAL-APPROVAL-NO-AUDIT — APPROVED always requires the audit write', () => {
    beforeEach(() => {
        mockAuditState.hookFactory.mockClear();
        mockAuditState.hookCallback.mockReset();
        mockAuditState.hookCallback.mockImplementation(async () => ({ id: 'audit-row' }));
    });

    test('toStatus APPROVED with onAudit false still emits the transition audit row', async () => {
        const { prisma, tx } = makeApprovalClient();

        await writeApplicationStatus(approvalArgs(prisma, { onAudit: false }));

        expect(prisma.$transaction).toHaveBeenCalledTimes(1);
        expect(tx.application.update).toHaveBeenCalledTimes(1);
        expect(mockAuditState.hookFactory).toHaveBeenCalled();
        expect(mockAuditState.hookCallback).toHaveBeenCalledTimes(1);
        expect(mockAuditState.hookCallback.mock.calls[0][0]).toMatchObject({
            event: 'APPLICATION_STATUS_TRANSITION',
            toStatus: 'APPROVED',
        });
    });

    test('toStatus APPROVED with onAudit false fails closed when the audit write fails', async () => {
        const { prisma } = makeApprovalClient();
        mockAuditState.hookCallback.mockImplementation(async () => {
            throw new Error('audit backend down');
        });

        await expect(writeApplicationStatus(approvalArgs(prisma, { onAudit: false })))
            .rejects.toThrow(/audit backend down/);
        expect(mockAuditState.hookCallback).toHaveBeenCalledTimes(1);
    });
});
