'use strict';

/**
 * Phase 1C — eight contractual THRSP prototype HTTP contracts (C05F680149)
 * plus ISO/IEC 17065 §7.6 on the certification-decision door.
 *
 * Real supertest requests against the Express route modules. Auth is injected
 * from x-test-user; Prisma/service calls that would need Postgres are mocked
 * so the suite is deterministic offline. Public reference doors (standards
 * comparison, herb reads, training types, image catalog) use the live modules.
 *
 *   1 standards analyzer
 *   2 survey
 *   3 stakeholder text-mining insights
 *   4 architecture / RBAC fail-closed
 *   5 herb knowledge (6 species × 300)
 *   6 image assessment (3 modules, 7-disease catalog)
 *   7 trace QR
 *   8 knowledge / training types
 *   annex 4 dataset export (5 published domains)
 */

const express = require('express');
const request = require('supertest');

jest.mock('../../shared/logger', () => {
    const l = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { ...l, createLogger: jest.fn(() => l) };
});

jest.mock('../../middleware/audit-logger', () => ({
    auditLogger: { log: jest.fn().mockResolvedValue({ id: 'audit-row' }), logWithin: jest.fn() },
    AuditCategory: { ADMIN: 'ADMIN', APPLICATION: 'APPLICATION', AUDIT: 'AUDIT', PAYMENT: 'PAYMENT' },
    AuditSeverity: { INFO: 'INFO', WARNING: 'WARNING', ERROR: 'ERROR', CRITICAL: 'CRITICAL', MEDIUM: 'MEDIUM' },
    ResourceType: { SYSTEM: 'SYSTEM', APPLICATION: 'APPLICATION', PAYMENT: 'PAYMENT' },
    statusTransitionAuditHook: () => async () => {},
}));

jest.mock('../../middleware/auth-middleware', () => {
    const inject = (req, res, next) => {
        const raw = req.headers['x-test-user'];
        if (!raw) {
            return res.status(401).json({ success: false, error: 'Unauthorized', code: 'NO_TOKEN' });
        }
        req.user = JSON.parse(raw);
        return next();
    };
    const { requireRole } = jest.requireActual('../../middleware/role-middleware');
    return {
        authenticateAny: inject,
        authenticateProvider: inject,
        authenticateHealth: inject,
        requireRole,
    };
});

jest.mock('../../services/prisma-database', () => ({
    prisma: new Proxy({}, {
        get: (_target, prop) => {
            if (prop === '$transaction') {
                return async (cb) => cb({});
            }
            return new Proxy({}, { get: () => jest.fn() });
        },
    }),
}));

const mockAnalyze = jest.fn();
const mockVisible = jest.fn();
jest.mock('../../middleware/require-visible-application', () => ({
    isApplicationVisibleTo: (...args) => mockVisible(...args),
}));
jest.mock('../../services/holder-access', () => ({
    holderScope: async (req) => ({ userId: req.user.id, readIds: [], editIds: [] }),
}));
jest.mock('../../services/standards-analyzer-service', () => {
    const actual = jest.requireActual('../../services/standards-analyzer-service');
    return {
        ...actual,
        analyzeApplication: (...args) => mockAnalyze(...args),
    };
});

const mockSurvey = {
    createTemplate: jest.fn(),
    activateTemplate: jest.fn(),
    closeTemplate: jest.fn(),
    listTemplates: jest.fn(),
    listActiveTemplates: jest.fn(),
    getTemplate: jest.fn(),
    submitResponse: jest.fn(),
    getTemplateStats: jest.fn(),
    exportResponsesCsv: jest.fn(),
    withdrawResearchConsent: jest.fn(),
    createInterview: jest.fn(),
    listInterviews: jest.fn(),
    anonymiseInterview: jest.fn(),
};
jest.mock('../../services/survey-service', () => ({
    ...mockSurvey,
    TEMPLATE_STATUS: { DRAFT: 'DRAFT', ACTIVE: 'ACTIVE', CLOSED: 'CLOSED' },
}));

const mockInsights = jest.fn();
jest.mock('../../services/stakeholder-insight-service', () => ({
    getStakeholderInsights: (...args) => mockInsights(...args),
    BASIS: { SYSTEM: 'SYSTEM', CORPUS: 'CORPUS' },
}));

const mockHerbs = {
    listSpecies: jest.fn(),
    getSpecies: jest.fn(),
    listEntries: jest.fn(),
    createEntry: jest.fn(),
    updateEntry: jest.fn(),
    deleteEntry: jest.fn(),
    bulkImportEntries: jest.fn(),
    getCoverageStats: jest.fn(),
};
jest.mock('../../services/herb-knowledge-service', () => ({
    ...mockHerbs,
    CATEGORIES: ['VARIETY', 'ACTIVE_COMPOUND', 'CULTIVATION', 'HARVEST', 'PROCESSING', 'DISEASE', 'LEGAL', 'GENERAL'],
    KPI_TARGET_PER_HERB: 300,
}));

const mockResolveGeneric = jest.fn();
const mockResolvePlotCycle = jest.fn();
jest.mock('../../services/trace-service', () => {
    const actual = jest.requireActual('../../services/trace-service');
    return {
        ...actual,
        resolveTraceByGenericQr: (...args) => mockResolveGeneric(...args),
        resolveTraceByPlotCycleQr: (...args) => mockResolvePlotCycle(...args),
    };
});

jest.mock('../../services/qrcode/qrcode-service', () => ({}));

const mockApproveCertification = jest.fn();
jest.mock('../../services/certification-decision-service', () => ({
    approveCertification: (...args) => mockApproveCertification(...args),
    refuseCertification: jest.fn(),
    requestCertificationCorrection: jest.fn(),
}));

jest.mock('../../services/application-service', () => ({
    listAuditorDashboardApplications: jest.fn(),
    findAuditDecisionApplication: jest.fn(),
    findAuditDecisionPostWriteSlice: jest.fn(),
    writeInspectionStart: jest.fn(),
    findApplicationForFinalApproval: jest.fn(),
    listFinalApprovalQueue: jest.fn(),
    updateApplicationColumns: jest.fn(),
    findFirstWithWhere: jest.fn(),
    listAuditorsByIds: jest.fn(),
}));
jest.mock('../../services/application-status-writer', () => ({
    writeApplicationStatus: jest.fn(),
    unpaidMilestonesBefore: jest.fn(async () => []),
}));
jest.mock('../../services/certificate-service', () => ({
    generateCertificate: jest.fn(),
    revokeCertificateForApplication: jest.fn(),
}));
jest.mock('../../services/notification-service', () => ({
    createNotification: jest.fn(),
    createBulkNotifications: jest.fn(),
}));
jest.mock('../../services/user-lookup-service', () => ({
    resolveUserIdFromHealthIdSecurely: jest.fn(),
}));
jest.mock('../../services/invoice-service', () => ({
    listSettlementsForApplication: jest.fn(),
    listSettlementsByApplicationIds: jest.fn(),
}));
jest.mock('../../services/phase-billing-service', () => ({
    computePhaseSettlement: jest.fn(() => ({})),
    getServiceTypesForPhaseComponent: jest.fn(() => []),
    getCanonicalServiceTypeForComponent: jest.fn(() => null),
    isInvoicePaidStatus: jest.fn(() => false),
}));
jest.mock('../../services/traceability-service', () => ({}));
jest.mock('../../services/car-evidence-files', () => ({}));
jest.mock('../../services/document-service', () => ({
    listSopDocumentsForUser: jest.fn(async () => [{ id: 'sop-1', title: 'คู่มือ' }]),
}));

const { DATASET_DOMAINS } = require('../../data/datasets/dataset-domains');
const { DISEASE_CLASSES } = require('../../services/image-assessment/disease-classifier');
const { CERT_DECISION_REFUSALS } = require('../../services/certification-decision-separation');
const workflowTransitionService = require('../../services/workflow-transition-service');
const { ERROR_CODES } = require('../../shared/error-codes');

const APP_ID = '11111111-1111-4111-8111-111111111111';
const TEMPLATE_ID = '22222222-2222-4222-8222-222222222222';
const ORG = 'org-1';

const asUser = (user) => JSON.stringify(user);
const ADMIN = {
    id: 'admin-uuid', role: 'system_admin_dtam', canonicalRole: 'system_admin_dtam', organizationId: ORG,
};
const REVIEWER = {
    id: 'rev-uuid', role: 'document_reviewer', canonicalRole: 'document_reviewer', organizationId: ORG,
};
const INSPECTOR = {
    id: 'AUD-1', role: 'field_inspector', canonicalRole: 'field_inspector', organizationId: ORG,
};
const APPROVER = {
    id: 'HEAD-9', role: 'certificate_approver', canonicalRole: 'certificate_approver', organizationId: ORG,
};
const HEALTH = { id: 'health-uuid', role: 'health', canonicalRole: 'health', canonicalId: 'tok_health' };
const FINANCE = {
    id: 'fin-uuid', role: 'finance_officer_dtam', canonicalRole: 'finance_officer_dtam', organizationId: ORG,
};

function mount(path, router) {
    const app = express();
    app.use(express.json());
    app.use(path, router);
    return app;
}

beforeEach(() => {
    jest.clearAllMocks();
    mockVisible.mockResolvedValue(true);
});

describe('prototype 1 — standards analyzer HTTP', () => {
    const app = () => mount('/api/standards', require('../../routes/api/certificates/standards'));

    test('GET /api/standards lists THAI_GACP · WHO · ASEAN without auth', async () => {
        const res = await request(app()).get('/api/standards');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.map((row) => row.code)).toEqual(['THAI_GACP', 'WHO', 'ASEAN']);
        expect(res.body.count).toBe(3);
    });

    test('GET /comparison without a token is 401 fail-closed', async () => {
        const res = await request(app()).get('/api/standards/comparison');
        expect(res.status).toBe(401);
        expect(res.body.code).toBe('NO_TOKEN');
    });

    test('GET /comparison as staff returns the topic table', async () => {
        const res = await request(app()).get('/api/standards/comparison').set('x-test-user', asUser(REVIEWER));
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(Array.isArray(res.body.data.topics)).toBe(true);
        expect(res.body.data.topics.length).toBeGreaterThan(0);
        expect(res.body.data.standards.map((row) => row.code)).toEqual(['THAI_GACP', 'WHO', 'ASEAN']);
    });

    test('GET /asean/comparison returns the 10-country draft table', async () => {
        const res = await request(app()).get('/api/standards/asean/comparison');
        expect(res.status).toBe(200);
        expect(res.body.count).toBe(10);
        expect(res.body.data).toHaveLength(10);
    });

    test('GET /:code/analyze/:id without token is 401; staff 200 carries MET vocabulary', async () => {
        const anon = await request(app()).get(`/api/standards/WHO/analyze/${APP_ID}`);
        expect(anon.status).toBe(401);

        mockAnalyze.mockResolvedValue({
            standard: { code: 'WHO' },
            requirements: [{ status: 'MET' }],
            summary: { total: 1, met: 1 },
        });
        const ok = await request(app())
            .get(`/api/standards/WHO/analyze/${APP_ID}`)
            .set('x-test-user', asUser(REVIEWER));
        expect(ok.status).toBe(200);
        expect(ok.body.data.requirements[0].status).toBe('MET');
        expect(mockAnalyze).toHaveBeenCalled();
    });

    test('analyze refuses a non-UUID application id with 400', async () => {
        const res = await request(app())
            .get('/api/standards/WHO/analyze/not-a-uuid')
            .set('x-test-user', asUser(REVIEWER));
        expect(res.status).toBe(400);
        expect(res.body.error).toBe('INVALID_APPLICATION_ID');
        expect(mockAnalyze).not.toHaveBeenCalled();
    });
});

describe('prototype 2 — survey HTTP', () => {
    const app = () => mount('/api/surveys', require('../../routes/api/surveys/surveys'));

    test('GET /active without token is 401', async () => {
        const res = await request(app()).get('/api/surveys/active');
        expect(res.status).toBe(401);
    });

    test('GET /research-consent as HEALTH returns the versioned notice', async () => {
        const res = await request(app())
            .get('/api/surveys/research-consent')
            .set('x-test-user', asUser(HEALTH));
        expect(res.status).toBe(200);
        expect(res.body.data.version).toEqual(expect.any(String));
        expect(res.body.data.title).toEqual(expect.any(String));
    });

    test('POST /templates as reviewer is 403 and does not create', async () => {
        const res = await request(app())
            .post('/api/surveys/templates')
            .set('x-test-user', asUser(REVIEWER))
            .send({ code: 'X', title: 'x', questions: [] });
        expect(res.status).toBe(403);
        expect(mockSurvey.createTemplate).not.toHaveBeenCalled();
    });

    test('POST /templates as DTAM admin is 201 with the created row', async () => {
        mockSurvey.createTemplate.mockResolvedValue({ id: TEMPLATE_ID, code: 'F1' });
        const res = await request(app())
            .post('/api/surveys/templates')
            .set('x-test-user', asUser(ADMIN))
            .send({ code: 'F1', title: 'แบบสำรวจ', questions: [{ questionText: 'q', questionType: 'TEXT' }] });
        expect(res.status).toBe(201);
        expect(res.body).toEqual({ success: true, data: { id: TEMPLATE_ID, code: 'F1' } });
    });

    test('GET /templates/:id/stats as reviewer is aggregate-only in the caller organization', async () => {
        mockSurvey.getTemplateStats.mockResolvedValue({ templateId: TEMPLATE_ID, totalResponses: 2 });
        const res = await request(app())
            .get(`/api/surveys/templates/${TEMPLATE_ID}/stats`)
            .set('x-test-user', asUser(REVIEWER));
        expect(res.status).toBe(200);
        expect(res.body.data.totalResponses).toBe(2);
        expect(mockSurvey.getTemplateStats).toHaveBeenCalledWith(TEMPLATE_ID, {
            scope: { organizationId: ORG },
            aggregateOnly: true,
        });
    });

    test('GET /templates/:id/export as reviewer is 403', async () => {
        const res = await request(app())
            .get(`/api/surveys/templates/${TEMPLATE_ID}/export`)
            .set('x-test-user', asUser(REVIEWER));
        expect(res.status).toBe(403);
        expect(mockSurvey.exportResponsesCsv).not.toHaveBeenCalled();
    });
});

describe('prototype 3 — stakeholder insights HTTP', () => {
    const app = () => mount('/api/surveys', require('../../routes/api/surveys/surveys'));

    test('GET /insights without token is 401; reviewer is 403', async () => {
        expect((await request(app()).get('/api/surveys/insights')).status).toBe(401);
        const forbidden = await request(app())
            .get('/api/surveys/insights')
            .set('x-test-user', asUser(REVIEWER));
        expect(forbidden.status).toBe(403);
        expect(mockInsights).not.toHaveBeenCalled();
    });

    test('GET /insights as DTAM admin returns keywords and themes', async () => {
        mockInsights.mockResolvedValue({
            basis: 'CORPUS',
            documentCount: 4,
            keywords: [{ term: 'แหล่งน้ำ', count: 3 }],
            themes: [{ id: 'WATER' }],
        });
        const res = await request(app())
            .get('/api/surveys/insights?basis=CORPUS')
            .set('x-test-user', asUser(ADMIN));
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.keywords[0].term).toBe('แหล่งน้ำ');
        expect(mockInsights).toHaveBeenCalledWith({
            basis: 'CORPUS',
            scope: { organizationId: ORG },
        });
    });
});

describe('prototype 4 — architecture RBAC fail-closed', () => {
    test('admin telemetry summary without a token is 401', async () => {
        const app = express();
        app.use('/api/admin', require('../../routes/api/admin'));
        const res = await request(app).get('/api/admin/route-telemetry');
        expect(res.status).toBe(401);
    });

    test('admin telemetry summary as a reviewer is 403', async () => {
        const app = express();
        app.use('/api/admin', require('../../routes/api/admin'));
        const res = await request(app)
            .get('/api/admin/route-telemetry')
            .set('x-test-user', asUser(REVIEWER));
        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
    });

    test('staff survey stats without an organization is 400 NO_ORGANIZATION', async () => {
        const app = mount('/api/surveys', require('../../routes/api/surveys/surveys'));
        const res = await request(app)
            .get(`/api/surveys/templates/${TEMPLATE_ID}/stats`)
            .set('x-test-user', asUser({ ...REVIEWER, organizationId: null }));
        expect(res.status).toBe(ERROR_CODES.NO_ORGANIZATION.httpStatus);
        expect(res.body.code).toBe('NO_ORGANIZATION');
        expect(mockSurvey.getTemplateStats).not.toHaveBeenCalled();
    });
});

describe('prototype 5 — herb knowledge HTTP', () => {
    const app = () => mount('/api/herbs', require('../../routes/api/herbs/herbs'));

    test('GET /coverage is public and reports the 300-entry KPI target', async () => {
        mockHerbs.getCoverageStats.mockResolvedValue({
            target: 300,
            totalHerbs: 6,
            herbsMeetingTarget: 0,
            totalEntries: 0,
            herbs: [],
        });
        const res = await request(app()).get('/api/herbs/coverage');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.target).toBe(300);
        expect(res.body.data.totalHerbs).toBe(6);
    });

    test('GET / lists species without auth', async () => {
        mockHerbs.listSpecies.mockResolvedValue([{ code: 'CANNABIS', entryCount: 0 }]);
        const res = await request(app()).get('/api/herbs');
        expect(res.status).toBe(200);
        expect(res.body.data[0].code).toBe('CANNABIS');
    });

    test('POST /:code/entries as reviewer is 403; admin is 201', async () => {
        const denied = await request(app())
            .post('/api/herbs/CANNABIS/entries')
            .set('x-test-user', asUser(REVIEWER))
            .send({ category: 'VARIETY', title: 't', content: 'c' });
        expect(denied.status).toBe(403);
        expect(mockHerbs.createEntry).not.toHaveBeenCalled();

        mockHerbs.createEntry.mockResolvedValue({ id: 'e1' });
        const created = await request(app())
            .post('/api/herbs/CANNABIS/entries')
            .set('x-test-user', asUser(ADMIN))
            .send({ category: 'VARIETY', title: 'พันธุ์', content: 'x' });
        expect(created.status).toBe(201);
        expect(created.body.data.id).toBe('e1');
    });
});

describe('prototype 6 — image assessment HTTP', () => {
    const app = () => mount('/api/image-assessment', require('../../routes/api/audit/image-assessment'));

    test('GET /catalog without token is 401; HEALTH is 403', async () => {
        expect((await request(app()).get('/api/image-assessment/catalog')).status).toBe(401);
        const health = await request(app())
            .get('/api/image-assessment/catalog')
            .set('x-test-user', asUser({ ...HEALTH, role: 'health', canonicalRole: 'health' }));
        expect(health.status).toBe(403);
    });

    test('GET /catalog as field inspector returns 3-module catalog and 7-disease list', async () => {
        const res = await request(app())
            .get('/api/image-assessment/catalog')
            .set('x-test-user', asUser(INSPECTOR));
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.accuracyTarget).toBe(0.85);
        expect(res.body.data.diseases).toEqual(expect.arrayContaining(DISEASE_CLASSES));
        expect(res.body.data.diseases).toEqual(expect.arrayContaining([
            'HEALTHY', 'LEAF_BLIGHT', 'POWDERY_MILDEW', 'LEAF_SPOT',
            'ROOT_ROT', 'WILT', 'PEST',
        ]));
        expect(Array.isArray(res.body.data.qualityDimensions)).toBe(true);
        expect(res.body.data.qualityDimensions.length).toBeGreaterThan(0);
    });

    test('POST /assess without an image is 400 NO_IMAGE', async () => {
        const res = await request(app())
            .post('/api/image-assessment/assess')
            .set('x-test-user', asUser(INSPECTOR))
            .field('herbCode', 'CANNABIS');
        expect(res.status).toBe(400);
        expect(res.body.error).toBe('NO_IMAGE');
    });
});

describe('prototype 7 — trace QR HTTP', () => {
    const app = () => mount('/api/trace', require('../../routes/api/trace/trace'));

    test('GET /api/trace/:qrCode is public and returns the resolver payload', async () => {
        mockResolveGeneric.mockResolvedValue({
            status: 200,
            body: { success: true, data: { qrCode: 'LOT-1', certified: true } },
        });
        const res = await request(app()).get('/api/trace/LOT-1');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.qrCode).toBe('LOT-1');
        expect(mockResolveGeneric).toHaveBeenCalledWith('LOT-1', expect.any(Object));
    });

    test('unknown QR is the resolver 404, not a 500', async () => {
        mockResolveGeneric.mockResolvedValue({
            status: 404,
            body: { success: false, message: 'ไม่พบข้อมูลการตรวจสอบย้อนกลับ' },
        });
        const res = await request(app()).get('/api/trace/missing-qr');
        expect(res.status).toBe(404);
        expect(res.body.success).toBe(false);
    });

    test('GET /plot-cycle/:qrCode uses the plot-cycle resolver', async () => {
        mockResolvePlotCycle.mockResolvedValue({
            status: 200,
            body: { success: true, data: { plotCode: 'P-1' } },
        });
        const res = await request(app()).get('/api/trace/plot-cycle/P-1');
        expect(res.status).toBe(200);
        expect(res.body.data.plotCode).toBe('P-1');
    });
});

describe('prototype 8 — knowledge / training HTTP', () => {
    test('GET /api/training-records/types is public and lists GACP course types', async () => {
        const app = mount('/api/training-records', require('../../routes/api/documents/training-records'));
        const res = await request(app).get('/api/training-records/types');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.map((row) => row.value)).toEqual(expect.arrayContaining([
            'GACP_BASIC', 'HYGIENE', 'HARVEST', 'QUALITY',
        ]));
    });

    test('GET /api/sop-documents without token is 401; HEALTH lists own drafts', async () => {
        const app = mount('/api/sop-documents', require('../../routes/api/documents/sop-documents'));
        expect((await request(app).get('/api/sop-documents')).status).toBe(401);
        const res = await request(app)
            .get('/api/sop-documents')
            .set('x-test-user', asUser(HEALTH));
        expect(res.status).toBe(200);
        expect(res.body.data[0].id).toBe('sop-1');
    });
});

describe('annex 4 — dataset export HTTP', () => {
    const app = () => mount('/api/datasets', require('../../routes/api/datasets/datasets'));

    test('GET / without token is 401', async () => {
        expect((await request(app()).get('/api/datasets')).status).toBe(401);
    });

    test('catalog publishes exactly the 5 contracted domains; only DTAM admin may export', async () => {
        const reviewer = await request(app())
            .get('/api/datasets')
            .set('x-test-user', asUser(REVIEWER));
        expect(reviewer.status).toBe(200);
        expect(reviewer.body.data.canExport).toBe(false);
        expect(reviewer.body.data.domains.map((row) => row.key)).toEqual(DATASET_DOMAINS.map((d) => d.key));
        expect(DATASET_DOMAINS.map((d) => d.key)).toEqual([
            'cultivation-logs',
            'harvest-batches',
            'trace-scans',
            'survey-responses',
            'survey-questions',
        ]);

        const admin = await request(app())
            .get('/api/datasets')
            .set('x-test-user', asUser(ADMIN));
        expect(admin.body.data.canExport).toBe(true);
    });

    test('domain export as reviewer is 403 DATASET_EXPORT_FORBIDDEN', async () => {
        const res = await request(app())
            .get('/api/datasets/cultivation-logs/export?format=csv')
            .set('x-test-user', asUser(REVIEWER));
        expect(res.status).toBe(403);
        expect(res.body.error).toBe('DATASET_EXPORT_FORBIDDEN');
    });
});

describe('ISO/IEC 17065 §7.6 — auditorId !== headAuditorId on the HTTP decision door', () => {
    const app = () => mount('/api/provider/auditor', require('../../routes/api/provider/auditor'));

    test('field inspector cannot POST final-approvals (CERT_DECIDERS fail-closed)', async () => {
        const res = await request(app())
            .post(`/api/provider/auditor/applications/${APP_ID}/final-approvals`)
            .set('x-test-user', asUser(INSPECTOR))
            .send({ reason: 'ตรวจครบถ้วน อนุมัติ' });
        expect(res.status).toBe(403);
        expect(mockApproveCertification).not.toHaveBeenCalled();
    });

    test('finance officer cannot POST final-approvals', async () => {
        const res = await request(app())
            .post(`/api/provider/auditor/applications/${APP_ID}/final-approvals`)
            .set('x-test-user', asUser(FINANCE))
            .send({ reason: 'ตรวจครบถ้วน อนุมัติ' });
        expect(res.status).toBe(403);
        expect(mockApproveCertification).not.toHaveBeenCalled();
    });

    test('the evaluator deciding their own file is refused with EVALUATOR_CANNOT_DECIDE', async () => {
        mockApproveCertification.mockImplementation(async ({ actor }) => {
            workflowTransitionService.buildTransitionUpdate({
                application: {
                    status: 'AUDIT_PASSED',
                    formData: {},
                    workflowHistory: [],
                    auditorId: actor.id,
                    headAuditorId: null,
                },
                toState: 'APPROVED',
                actorId: actor.id,
                actorRole: actor.canonicalRole,
                comment: 'ตรวจครบถ้วน อนุมัติ',
            });
        });

        const samePerson = { ...APPROVER, id: 'AUD-1' };
        const res = await request(app())
            .post(`/api/provider/auditor/applications/${APP_ID}/final-approvals`)
            .set('x-test-user', asUser(samePerson))
            .send({ reason: 'ตรวจครบถ้วน อนุมัติ' });

        expect(res.status).toBe(409);
        expect(res.body.code).toBe(CERT_DECISION_REFUSALS.EVALUATOR_CANNOT_DECIDE);
        expect(res.body.success).toBe(false);
    });

    test('a different certificate_approver may decide; recorded headAuditorId differs from auditorId', async () => {
        mockApproveCertification.mockImplementation(async ({ actor }) => {
            const application = {
                status: 'AUDIT_PASSED',
                formData: {},
                workflowHistory: [],
                auditorId: 'AUD-1',
                headAuditorId: null,
            };
            const transition = workflowTransitionService.buildTransitionUpdate({
                application,
                toState: 'APPROVED',
                actorId: actor.id,
                actorRole: actor.canonicalRole,
                comment: 'ตรวจครบถ้วน อนุมัติ',
            });
            expect(transition.updateData.headAuditorId).toBe(actor.id);
            expect(transition.updateData.headAuditorId).not.toBe(application.auditorId);
            return {
                id: APP_ID,
                applicationNumber: 'APP-001',
                status: 'CERTIFIED',
                certificateNumber: 'GACP-1',
                auditorId: application.auditorId,
                headAuditorId: transition.updateData.headAuditorId,
            };
        });

        const res = await request(app())
            .post(`/api/provider/auditor/applications/${APP_ID}/final-approvals`)
            .set('x-test-user', asUser(APPROVER))
            .send({ reason: 'ตรวจครบถ้วน อนุมัติ' });

        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.headAuditorId).toBe('HEAD-9');
        expect(res.body.data.auditorId).toBe('AUD-1');
        expect(res.body.data.headAuditorId).not.toBe(res.body.data.auditorId);
        expect(mockApproveCertification).toHaveBeenCalledWith(expect.objectContaining({
            applicationRef: APP_ID,
            actor: expect.objectContaining({ id: 'HEAD-9' }),
            reason: 'ตรวจครบถ้วน อนุมัติ',
        }));
    });
});
