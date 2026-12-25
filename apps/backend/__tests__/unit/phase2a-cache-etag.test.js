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
