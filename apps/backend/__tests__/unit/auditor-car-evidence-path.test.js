/**
 * GET /applications/:id/car-evidence/:fileId must serve only a file that lives
 * under uploads/car for the assigned inspector. A traversal file id, or a
 * stored record whose filename walks out of that folder, must 404 and must
 * never return bytes from outside the uploads root.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');

jest.mock('../../middleware/auth-middleware', () => {
    const authenticateProvider = (req, res, next) => {
        const role = req.headers['x-test-role'];
        if (!role || role === 'anonymous') {
            return res.status(401).json({ success: false, error: 'Unauthorized' });
        }
        req.user = {
            id: req.headers['x-test-user-id'] || 'inspector-1',
            role,
            canonicalRole: req.headers['x-test-canonical-role'] || role,
            organizationId: req.headers['x-test-organization-id'] || 'org-1',
        };
        return next();
    };
    const requireRole = () => (_req, _res, next) => next();
    return {
        authenticateProvider,
        authenticateHealth: authenticateProvider,
        authenticateAny: authenticateProvider,
        authenticateToken: authenticateProvider,
        requireRole,
        optionalAuth: authenticateProvider,
        requireVerification: (_req, _res, next) => next(),
        checkPermission: () => (_req, _res, next) => next(),
        rateLimitSensitive: () => (_req, _res, next) => next(),
    };
});

const mockFindFirst = jest.fn();
const mockExecuteRaw = jest.fn().mockResolvedValue(1);
jest.mock('../../services/prisma-database', () => ({
    prisma: {
        application: { findFirst: (...args) => mockFindFirst(...args) },
        $executeRaw: (...args) => mockExecuteRaw(...args),
        $queryRaw: jest.fn().mockResolvedValue([]),
        $transaction: async (cb) => cb({
            application: { findFirst: (...args) => mockFindFirst(...args), update: jest.fn() },
            $executeRaw: (...args) => mockExecuteRaw(...args),
            $queryRaw: jest.fn().mockResolvedValue([]),
        }),
    },
}));

jest.mock('../../shared/logger', () => {
    const mockLogger = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { ...mockLogger, createLogger: jest.fn(() => mockLogger) };
});

const { BASE_UPLOAD_DIR } = require('../../services/uploads-root');

const INSPECTOR = {
    'x-test-role': 'auditor',
    'x-test-canonical-role': 'field_inspector',
    'x-test-user-id': 'inspector-1',
    'x-test-organization-id': 'org-1',
};

describe('auditor CAR evidence download stays inside uploads/car', () => {
    let app;
    let carDir;
    let storedName;
    let storedPath;
    const payload = Buffer.from('%PDF-car-evidence');

    beforeAll(() => {
        carDir = path.join(BASE_UPLOAD_DIR, 'car');
        fs.mkdirSync(carDir, { recursive: true });
        storedName = `CAR-semgrep-${Date.now()}.pdf`;
        storedPath = path.join(carDir, storedName);
        fs.writeFileSync(storedPath, payload);

        app = express();
        app.use('/api/provider/auditor', require('../../routes/api/provider/auditor'));
    });

    afterAll(() => {
        fs.rmSync(storedPath, { force: true });
    });

    beforeEach(() => {
        mockFindFirst.mockReset();
        mockExecuteRaw.mockClear();
        mockFindFirst.mockResolvedValue({
            id: 'app-1',
            formData: {
                carDocuments: [{ id: storedName, filename: storedName, path: `/uploads/car/${storedName}` }],
            },
        });
    });

    function get(fileId) {
        return request(app)
            .get(`/api/provider/auditor/applications/app-1/car-evidence/${encodeURIComponent(fileId)}`)
            .set(INSPECTOR)
            .buffer(true)
            .parse((res, cb) => {
                const chunks = [];
                res.on('data', (chunk) => chunks.push(chunk));
                res.on('end', () => cb(null, Buffer.concat(chunks)));
            });
    }

    it('serves the assigned inspector the stored PDF bytes', async () => {
        const res = await get(storedName);
        expect(res.status).toBe(200);
        expect(Buffer.from(res.body).equals(payload)).toBe(true);
    });

    it('refuses a traversal file id and does not read outside uploads/car', async () => {
        const res = await get('../../../../etc/passwd');
        expect(res.status).toBe(404);
        expect(Buffer.from(res.body).toString()).toMatch(/CAR_EVIDENCE_FILE_NOT_FOUND/);
        expect(Buffer.from(res.body).toString()).not.toMatch(/root:/);
    });

    it('does not follow a poisoned stored path out of the uploads root', async () => {
        mockFindFirst.mockResolvedValue({
            id: 'app-1',
            formData: {
                carDocuments: [{
                    id: storedName,
                    filename: '../../../../etc/passwd',
                    path: '/etc/passwd',
                }],
            },
        });
        const res = await get(storedName);
        expect(res.status).toBe(404);
        expect(Buffer.from(res.body).toString()).not.toMatch(/root:/);
    });
});
