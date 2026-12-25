'use strict';

/**
 * Phase 2A streaming Data Lake exporter: cursor pages, verified herb filter,
 * system_admin_dtam RBAC on the export door.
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

const mockAuditLog = jest.fn().mockResolvedValue({ id: 'audit-row' });
jest.mock('../../middleware/audit-logger', () => ({
    auditLogger: { log: (...args) => mockAuditLog(...args) },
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
        next();
    },
}));

const {
    createHerbKnowledgeExportStream,
    collectStream,
    herbKnowledgeWhere,
    VERIFIED_HERB_STATUSES,
} = require('../../services/streaming-dataset-exporter');

describe('herb knowledge streaming export', () => {
    beforeEach(() => {
        mockFindMany.mockReset();
    });

    test('filters strictly to CITED and SSRU_VERIFIED', () => {
        expect(VERIFIED_HERB_STATUSES).toEqual(['CITED', 'SSRU_VERIFIED']);
        expect(herbKnowledgeWhere()).toEqual({
            isActive: true,
            verificationStatus: { in: ['CITED', 'SSRU_VERIFIED'] },
        });
        expect(herbKnowledgeWhere({ herbCode: 'cannabis' }).herbCode).toBe('CANNABIS');
    });

    test('cursor-paginates and never issues an unbounded findMany', async () => {
        mockFindMany
            .mockResolvedValueOnce([
                {
                    id: 'e1', createdAt: new Date('2026-01-01T00:00:00Z'), herbCode: 'CANNABIS',
                    category: 'VARIETY', title: 'A', content: 'a', valueNumber: null, unit: null,
                    source: 'doc', verificationStatus: 'CITED',
                },
                {
                    id: 'e2', createdAt: new Date('2026-01-02T00:00:00Z'), herbCode: 'CANNABIS',
                    category: 'LEGAL', title: 'B', content: 'b', valueNumber: null, unit: null,
                    source: 'doc', verificationStatus: 'SSRU_VERIFIED',
                },
            ])
            .mockResolvedValueOnce([]);

        const stream = createHerbKnowledgeExportStream({ format: 'jsonl', pageSize: 2 });
        const body = (await collectStream(stream)).toString('utf8');
        const lines = body.trim().split('\n');
        expect(lines).toHaveLength(2);
        expect(JSON.parse(lines[0]).id).toBe('e1');
        expect(mockFindMany).toHaveBeenCalledTimes(2);
        expect(mockFindMany.mock.calls[0][0].take).toBe(2);
        expect(mockFindMany.mock.calls[0][0].where.verificationStatus).toEqual({
            in: ['CITED', 'SSRU_VERIFIED'],
        });
        expect(mockFindMany.mock.calls[1][0].cursor).toEqual({ id: 'e2' });
        expect(mockFindMany.mock.calls[1][0].skip).toBe(1);
    });
});

describe('herb knowledge export door RBAC', () => {
    const express = require('express');
    const request = require('supertest');
    const datasetsRouter = require('../../routes/api/datasets/datasets');

    function app() {
        const server = express();
        server.use('/api/datasets', datasetsRouter);
        return server;
    }

    const asUser = (u) => JSON.stringify(u);

    test('returns 401 with no token', async () => {
        const res = await request(app()).get('/api/datasets/herb-knowledge/export?format=csv');
        expect(res.status).toBe(401);
    });

    test('returns 403 for system_admin_platform', async () => {
        const res = await request(app())
            .get('/api/datasets/herb-knowledge/export?format=csv')
            .set('x-test-user', asUser({
                id: 'u1', canonicalRole: 'system_admin_platform', organizationId: 'org-1',
            }));
        expect(res.status).toBe(403);
    });

    test('system_admin_dtam receives a streamed CSV of verified rows', async () => {
        mockFindMany.mockResolvedValue([
            {
                id: 'e1', createdAt: new Date('2026-01-01T00:00:00Z'), herbCode: 'TURMERIC',
                category: 'VARIETY', title: 'ขมิ้น', content: 'เนื้อหา', valueNumber: null, unit: null,
                source: 'doc', verificationStatus: 'CITED',
            },
        ]);
        const res = await request(app())
            .get('/api/datasets/herb-knowledge/export?format=csv')
            .set('x-test-user', asUser({
                id: 'admin', canonicalRole: 'system_admin_dtam', organizationId: 'org-1',
            }));
        expect(res.status).toBe(200);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.text).toContain('TURMERIC');
        expect(res.text).toContain('CITED');
    });

    test('opens the cursor once and stamps the SHA-256 of the exact streamed bytes', async () => {
        const crypto = require('crypto');
        mockAuditLog.mockClear();
        mockFindMany.mockResolvedValue([
            {
                id: 'e1', createdAt: new Date('2026-01-01T00:00:00Z'), herbCode: 'TURMERIC',
                category: 'VARIETY', title: 'ขมิ้น', content: 'เนื้อหา', valueNumber: null, unit: null,
                source: 'doc', verificationStatus: 'CITED',
            },
        ]);
        const res = await request(app())
            .get('/api/datasets/herb-knowledge/export?format=csv')
            .set('x-test-user', asUser({
                id: 'admin', canonicalRole: 'system_admin_dtam', organizationId: 'org-1',
            }));
        expect(res.status).toBe(200);
        // One row fits in the default page, so a single export request must
        // issue exactly one findMany. A second openStream() would double this.
        expect(mockFindMany).toHaveBeenCalledTimes(1);
        const streamed = Buffer.from(res.text, 'utf8');
        const expected = `sha256-${crypto.createHash('sha256').update(streamed).digest('base64')}`;
        expect(mockAuditLog).toHaveBeenCalled();
        expect(mockAuditLog.mock.calls[0][0].metadata.sha256).toBe(expected);
    });
});
