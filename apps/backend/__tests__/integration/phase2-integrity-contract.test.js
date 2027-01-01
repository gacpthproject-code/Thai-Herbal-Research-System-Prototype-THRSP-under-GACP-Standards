'use strict';

/**
 * Phase 2C integrity contracts:
 *   - public-read-cache never stores or replays 4xx/5xx bodies
 *   - 2xx public reads carry an ETag and honour If-None-Match with 304
 *   - GET /api/datasets/herb-knowledge/export is 401 / 403 / verified-only
 */

jest.mock('../../shared/logger', () => {
    const l = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { ...l, createLogger: jest.fn(() => l) };
});

const mockFindMany = jest.fn();
jest.mock('../../services/prisma-database', () => ({
    prisma: {
        herbKnowledgeEntry: {
            findMany: (...args) => mockFindMany(...args),
        },
    },
}));

jest.mock('../../middleware/audit-logger', () => ({
    auditLogger: { log: jest.fn().mockResolvedValue({ id: 'audit-row' }) },
    AuditCategory: { ADMIN: 'ADMIN' },
    AuditSeverity: { INFO: 'INFO' },
    ResourceType: { SYSTEM: 'SYSTEM' },
}));

jest.mock('../../middleware/auth-middleware', () => ({
    authenticateProvider: (req, res, next) => {
        const raw = req.headers['x-test-user'];
        if (!raw) {
            return res.status(401).json({ success: false, error: 'Unauthorized', code: 'NO_TOKEN' });
        }
        req.user = JSON.parse(raw);
        return next();
    },
}));

const ORIGINAL_CACHE_MEMORY = process.env.CACHE_MEMORY;

beforeEach(() => {
    process.env.CACHE_MEMORY = '1';
    jest.resetModules();
    mockFindMany.mockReset();
});

afterAll(() => {
    if (ORIGINAL_CACHE_MEMORY === undefined) {
        delete process.env.CACHE_MEMORY;
    } else {
        process.env.CACHE_MEMORY = ORIGINAL_CACHE_MEMORY;
    }
});

describe('public-read-cache contract', () => {
    function cacheApp(handler) {
        const express = require('express');
        const { publicReadCache } = require('../../middleware/public-read-cache');
        const cacheService = require('../../services/cache-service');
        cacheService.clearMemory();
        const app = express();
        app.get(
            '/api/master-data/probe',
            publicReadCache({ keyFromReq: () => 'phase2c:probe', ttl: 120 }),
            handler,
        );
        return { app, cacheService };
    }

    test.each([
        [400, { success: false, error: 'bad request' }],
        [404, { success: false, error: 'missing' }],
        [500, { success: false, error: 'boom' }],
    ])('%s JSON is not cached and is not replayed', async (statusCode, errorBody) => {
        const request = require('supertest');
        let hits = 0;
        const { app, cacheService } = cacheApp((_req, res) => {
            hits += 1;
            if (hits === 1) {
                return res.status(statusCode).json(errorBody);
            }
            return res.json({ success: true, recovered: true, hits });
        });

        const first = await request(app).get('/api/master-data/probe');
        expect(first.status).toBe(statusCode);
        expect(first.body).toEqual(errorBody);
        expect(first.headers['cache-control'] || '').not.toMatch(/public/);
        expect(await cacheService.get('phase2c:probe')).toBeNull();

        if (first.headers.etag) {
            const conditional = await request(app)
                .get('/api/master-data/probe')
                .set('If-None-Match', first.headers.etag);
            expect(conditional.status).not.toBe(304);
        }

        const second = await request(app).get('/api/master-data/probe');
        expect(second.status).toBe(200);
        expect(second.body).toEqual({ success: true, recovered: true, hits: expect.any(Number) });
        expect(second.body).not.toEqual(errorBody);
        expect(hits).toBeGreaterThan(1);
    });

    test('2xx JSON gets an ETag and a matching If-None-Match returns 304', async () => {
        const request = require('supertest');
        const { app } = cacheApp((_req, res) => res.json({ success: true, items: [1, 2] }));

        const first = await request(app).get('/api/master-data/probe');
        expect(first.status).toBe(200);
        expect(first.headers.etag).toMatch(/^W\/"/);
        expect(first.headers['cache-control']).toMatch(/public/);

        const second = await request(app)
            .get('/api/master-data/probe')
            .set('If-None-Match', first.headers.etag);
        expect(second.status).toBe(304);
        expect(second.text).toBe('');
    });
});

describe('GET /api/datasets/herb-knowledge/export', () => {
    const asUser = (u) => JSON.stringify(u);
    const ADMIN = { id: 'admin', canonicalRole: 'system_admin_dtam', organizationId: 'org-1' };
    const REVIEWER = { id: 'rev', canonicalRole: 'document_reviewer', organizationId: 'org-1' };
    const PLATFORM_ADMIN = { id: 'plat', canonicalRole: 'system_admin_platform', organizationId: 'org-1' };

    const FIXTURE = [
        {
            id: 'cited-1', createdAt: new Date('2026-01-01T00:00:00Z'), herbCode: 'TURMERIC',
            category: 'VARIETY', title: 'cited', content: 'ok', valueNumber: null, unit: null,
            source: 'doc', verificationStatus: 'CITED', isActive: true,
        },
        {
            id: 'ssru-1', createdAt: new Date('2026-01-02T00:00:00Z'), herbCode: 'TURMERIC',
            category: 'LEGAL', title: 'verified', content: 'ok', valueNumber: null, unit: null,
            source: 'doc', verificationStatus: 'SSRU_VERIFIED', isActive: true,
        },
        {
            id: 'draft-1', createdAt: new Date('2026-01-03T00:00:00Z'), herbCode: 'TURMERIC',
            category: 'GENERAL', title: 'draft', content: 'no', valueNumber: null, unit: null,
            source: 'ai', verificationStatus: 'AI_DRAFT', isActive: true,
        },
        {
            id: 'rejected-1', createdAt: new Date('2026-01-04T00:00:00Z'), herbCode: 'TURMERIC',
            category: 'GENERAL', title: 'rejected', content: 'no', valueNumber: null, unit: null,
            source: 'doc', verificationStatus: 'REJECTED', isActive: true,
        },
    ];

    function matchesWhere(row, where = {}) {
        if (where.isActive !== undefined && row.isActive !== where.isActive) {
            return false;
        }
        const allowed = where.verificationStatus && where.verificationStatus.in;
        if (Array.isArray(allowed) && !allowed.includes(row.verificationStatus)) {
            return false;
        }
        return true;
    }

    function app() {
        const express = require('express');
        const datasetsRouter = require('../../routes/api/datasets/datasets');
        const server = express();
        server.use('/api/datasets', datasetsRouter);
        return server;
    }

    beforeEach(() => {
        mockFindMany.mockImplementation(async ({ where } = {}) => FIXTURE.filter((row) => matchesWhere(row, where)));
    });

    test('unauthenticated request is 401', async () => {
        const request = require('supertest');
        const res = await request(app()).get('/api/datasets/herb-knowledge/export?format=jsonl');
        expect(res.status).toBe(401);
        expect(mockFindMany).not.toHaveBeenCalled();
    });

    test('non-system_admin_dtam role is 403', async () => {
        const request = require('supertest');
        const res = await request(app())
            .get('/api/datasets/herb-knowledge/export?format=jsonl')
            .set('x-test-user', asUser(REVIEWER));
        expect(res.status).toBe(403);
        expect(mockFindMany).not.toHaveBeenCalled();
    });

    test('system_admin_platform is 403', async () => {
        const request = require('supertest');
        const res = await request(app())
            .get('/api/datasets/herb-knowledge/export?format=jsonl')
            .set('x-test-user', asUser(PLATFORM_ADMIN));
        expect(res.status).toBe(403);
        expect(mockFindMany).not.toHaveBeenCalled();
    });

    test('authorized export returns only CITED and SSRU_VERIFIED rows', async () => {
        const request = require('supertest');
        const res = await request(app())
            .get('/api/datasets/herb-knowledge/export?format=jsonl')
            .set('x-test-user', asUser(ADMIN));
        expect(res.status).toBe(200);
        const rows = res.text.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line));
        expect(rows.map((row) => row.id).sort()).toEqual(['cited-1', 'ssru-1']);
        expect(rows.every((row) => row.verificationStatus === 'CITED' || row.verificationStatus === 'SSRU_VERIFIED')).toBe(true);
        expect(res.text).not.toContain('AI_DRAFT');
        expect(res.text).not.toContain('draft-1');
        expect(res.text).not.toContain('REJECTED');
        expect(res.text).not.toContain('rejected-1');
    });
});
