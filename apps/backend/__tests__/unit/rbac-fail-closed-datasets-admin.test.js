'use strict';

/**
 * Fail-closed RBAC on /api/datasets export doors and /api/admin.
 * Missing user/role and non-DTAM roles must 401/403 with no permissive fallback.
 */

const express = require('express');
const request = require('supertest');
const { requireAdmin } = require('../../middleware/require-admin');

jest.mock('../../shared/logger', () => {
    const l = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { ...l, createLogger: jest.fn(() => l) };
});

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
        next();
    },
}));

jest.mock('../../services/dataset-export-service', () => ({
    listDomains: jest.fn(() => []),
    exportDomain: jest.fn(),
    exportList: jest.fn(),
    exportBundle: jest.fn(),
    generateDataDictionaryMarkdown: jest.fn(() => '# dict'),
}));

const datasetsRouter = require('../../routes/api/datasets/datasets');
const { authenticateProvider } = require('../../middleware/auth-middleware');

function datasetsApp() {
    const app = express();
    app.use('/api/datasets', datasetsRouter);
    return app;
}

function adminApp() {
    const app = express();
    app.use(express.json());
    // Same gate as routes/api/admin/index.js: provider auth then DTAM admin.
    app.use('/api/admin', authenticateProvider, requireAdmin, (_req, res) => {
        res.json({ success: true, message: 'Admin API operational' });
    });
    return app;
}

const asUser = (u) => JSON.stringify(u);

describe('requireAdmin fail-closed', () => {
    function run(user) {
        const req = { user, method: 'GET', originalUrl: '/api/admin/health' };
        const res = {
            status: jest.fn().mockReturnThis(),
            json: jest.fn(),
        };
        const next = jest.fn();
        requireAdmin(req, res, next);
        return { res, next };
    }

    it('returns 401 when req.user is missing', () => {
        const { res, next } = run(undefined);
        expect(res.status).toHaveBeenCalledWith(401);
        expect(next).not.toHaveBeenCalled();
    });

    it('returns 403 when the role is missing', () => {
        const { res, next } = run({ id: 'u1' });
        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    });

    it('returns 403 for a non-DTAM provider role', () => {
        const { res, next } = run({ id: 'u1', role: 'document_reviewer' });
        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    });

    it('returns 403 for system_admin_platform (DTAM admin policy)', () => {
        const { res, next } = run({ id: 'u1', canonicalRole: 'system_admin_platform' });
        expect(res.status).toHaveBeenCalledWith(403);
        expect(next).not.toHaveBeenCalled();
    });
});

describe('/api/datasets export fail-closed', () => {
    it('returns 401 with no token', async () => {
        const res = await request(datasetsApp()).get('/api/datasets/cultivation-logs/export?format=csv');
        expect(res.status).toBe(401);
    });

    it('returns 403 when the authenticated user has no role', async () => {
        const res = await request(datasetsApp())
            .get('/api/datasets/cultivation-logs/export?format=csv')
            .set('x-test-user', asUser({ id: 'u1' }));
        expect(res.status).toBe(403);
    });

    it('returns 403 for a non-DTAM role', async () => {
        const res = await request(datasetsApp())
            .get('/api/datasets/bundle')
            .set('x-test-user', asUser({ id: 'u1', canonicalRole: 'document_reviewer' }));
        expect(res.status).toBe(403);
    });

    it('returns 403 for system_admin_platform', async () => {
        const res = await request(datasetsApp())
            .get('/api/datasets/cultivation-logs/export?format=csv')
            .set('x-test-user', asUser({ id: 'u1', canonicalRole: 'system_admin_platform' }));
        expect(res.status).toBe(403);
    });
});

describe('/api/admin fail-closed', () => {
    it('returns 401 with no token', async () => {
        const res = await request(adminApp()).get('/api/admin/health');
        expect(res.status).toBe(401);
    });

    it('returns 403 when the authenticated user has no role', async () => {
        const res = await request(adminApp())
            .get('/api/admin/health')
            .set('x-test-user', asUser({ id: 'u1' }));
        expect(res.status).toBe(403);
    });

    it('returns 403 for a non-DTAM role', async () => {
        const res = await request(adminApp())
            .get('/api/admin/health')
            .set('x-test-user', asUser({ id: 'u1', role: 'dispatcher' }));
        expect(res.status).toBe(403);
    });
});
