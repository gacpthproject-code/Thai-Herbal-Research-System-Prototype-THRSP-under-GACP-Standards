'use strict';

/**
 * Phase 2A: cache hit/miss/invalidation and weak ETag / 304 on public reads.
 */

jest.mock('../../shared/logger', () => {
    const l = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { ...l, createLogger: jest.fn(() => l) };
});

const ORIGINAL_CACHE_MEMORY = process.env.CACHE_MEMORY;

beforeEach(() => {
    process.env.CACHE_MEMORY = '1';
    jest.resetModules();
});

afterAll(() => {
    if (ORIGINAL_CACHE_MEMORY === undefined) {
        delete process.env.CACHE_MEMORY;
    } else {
        process.env.CACHE_MEMORY = ORIGINAL_CACHE_MEMORY;
    }
});

describe('cache-service memory fallback', () => {
    test('miss then hit then invalidation', async () => {
        const cacheService = require('../../services/cache-service');
        cacheService.clearMemory();
        const key = cacheService.herbCatalogKey('list:all');

        expect(await cacheService.get(key)).toBeNull();
        await cacheService.set(key, { success: true, count: 1 }, 120);
        expect(await cacheService.get(key)).toEqual({ success: true, count: 1 });

        await cacheService.invalidateHerbCatalog();
        expect(await cacheService.get(key)).toBeNull();
    });
});

describe('public read ETag / 304', () => {
    test('GET /api/herbs returns ETag and 304 on If-None-Match', async () => {
        jest.doMock('../../services/herb-knowledge-service', () => ({
            listSpecies: jest.fn().mockResolvedValue([{ code: 'CANNABIS', entryCount: 5 }]),
            getCoverageStats: jest.fn(),
            getSpecies: jest.fn(),
            listEntries: jest.fn(),
            createEntry: jest.fn(),
            updateEntry: jest.fn(),
            deleteEntry: jest.fn(),
            bulkImportEntries: jest.fn(),
        }));
        jest.doMock('../../middleware/auth-middleware', () => ({
            authenticateProvider: (_req, _res, next) => next(),
        }));
        jest.doMock('../../middleware/audit-logger', () => ({
            auditLogger: { log: jest.fn() },
            AuditCategory: { ADMIN: 'ADMIN' },
            AuditSeverity: { INFO: 'INFO' },
            ResourceType: { SYSTEM: 'SYSTEM' },
        }));

        const express = require('express');
        const request = require('supertest');
        const herbsRouter = require('../../routes/api/herbs/herbs');
        const app = express();
        app.use('/api/herbs', herbsRouter);

        const first = await request(app).get('/api/herbs');
        expect(first.status).toBe(200);
        expect(first.headers.etag).toMatch(/^W\/"/);
        expect(first.headers['cache-control']).toBe('public, max-age=60, stale-while-revalidate=300');

        const second = await request(app)
            .get('/api/herbs')
            .set('If-None-Match', first.headers.etag);
        expect(second.status).toBe(304);
        expect(second.text).toBe('');
    });
});

describe('publicReadCache does not poison the cache with error bodies', () => {
    function errorApp(statusCode, body) {
        const express = require('express');
        const { publicReadCache } = require('../../middleware/public-read-cache');
        const cacheService = require('../../services/cache-service');
        cacheService.clearMemory();
        const app = express();
        let hits = 0;
        app.get(
            '/api/master-data/probe',
            publicReadCache({ keyFromReq: () => 'master:probe-error', ttl: 120 }),
            (_req, res) => {
                hits += 1;
                if (hits === 1) {
                    return res.status(statusCode).json(body);
                }
                return res.json({ success: true, recovered: true, hits });
            },
        );
        return { app, hits: () => hits };
    }

    test.each([
        [404, { success: false, error: 'missing' }],
        [500, { success: false, error: 'boom' }],
    ])('%s JSON is not cached and is not replayed as 200', async (statusCode, errorBody) => {
        const request = require('supertest');
        const cacheService = require('../../services/cache-service');
        const { app, hits } = errorApp(statusCode, errorBody);

        const first = await request(app).get('/api/master-data/probe');
        expect(first.status).toBe(statusCode);
        expect(first.body).toEqual(errorBody);
        expect(first.headers['cache-control'] || '').not.toMatch(/public/);
        expect(await cacheService.get('master:probe-error')).toBeNull();

        const second = await request(app).get('/api/master-data/probe');
        expect(second.status).toBe(200);
        expect(second.body).toEqual({ success: true, recovered: true, hits: 2 });
        expect(hits()).toBe(2);
        expect(second.body).not.toEqual(errorBody);
    });
});
