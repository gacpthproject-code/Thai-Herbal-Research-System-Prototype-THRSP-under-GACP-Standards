'use strict';

/**
 * Phase 0 safety net: Server-Timing is always on; route telemetry stays
 * dark unless ENABLE_ROUTE_TELEMETRY=true.
 */

const express = require('express');
const request = require('supertest');
const serverTiming = require('../../middleware/server-timing');
const {
    routeTelemetry,
    getRouteTelemetrySummary,
    resetRouteTelemetry,
    isRouteTelemetryEnabled,
    MAX_ROUTE_KEYS,
    UNMATCHED_ROUTE,
    OVERFLOW_ROUTE,
} = require('../../middleware/route-telemetry');

const ORIGINAL_FLAG = process.env.ENABLE_ROUTE_TELEMETRY;

function buildApp() {
    const app = express();
    app.use(serverTiming);
    app.use(routeTelemetry);
    app.get('/ping/:id', (_req, res) => {
        res.json({ ok: true });
    });
    return app;
}

afterEach(() => {
    resetRouteTelemetry();
    if (ORIGINAL_FLAG === undefined) {
        delete process.env.ENABLE_ROUTE_TELEMETRY;
    } else {
        process.env.ENABLE_ROUTE_TELEMETRY = ORIGINAL_FLAG;
    }
});

describe('Server-Timing middleware', () => {
    test('sets Server-Timing: app;dur=<ms> on a normal response', async () => {
        const res = await request(buildApp()).get('/ping/abc');
        expect(res.status).toBe(200);
        expect(res.headers['server-timing']).toMatch(/^app;dur=\d+(\.\d+)?$/);
        const dur = Number(String(res.headers['server-timing']).split('dur=')[1]);
        expect(dur).toBeGreaterThanOrEqual(0);
    });

    test('still sets the header when the handler returns 404', async () => {
        const res = await request(buildApp()).get('/missing');
        expect(res.status).toBe(404);
        expect(res.headers['server-timing']).toMatch(/^app;dur=\d+(\.\d+)?$/);
    });

    test('appends app;dur= to a pre-existing Server-Timing header', async () => {
        const app = express();
        app.use(serverTiming);
        app.get('/timed', (_req, res) => {
            res.setHeader('Server-Timing', 'db;dur=3.2');
            res.json({ ok: true });
        });

        const res = await request(app).get('/timed');
        expect(res.status).toBe(200);
        expect(res.headers['server-timing']).toMatch(/^db;dur=3\.2, app;dur=\d+(\.\d+)?$/);
    });

    test('appends app;dur= when Server-Timing was set as a string array', async () => {
        const app = express();
        app.use(serverTiming);
        app.get('/timed', (_req, res) => {
            res.setHeader('Server-Timing', ['db;dur=3.2', 'cache;dur=1.0']);
            res.json({ ok: true });
        });

        const res = await request(app).get('/timed');
        expect(res.status).toBe(200);
        expect(res.headers['server-timing']).toMatch(/^db;dur=3\.2, cache;dur=1\.0, app;dur=\d+(\.\d+)?$/);
    });
});

describe('route telemetry guard', () => {
    test('is disabled unless ENABLE_ROUTE_TELEMETRY=true', async () => {
        delete process.env.ENABLE_ROUTE_TELEMETRY;
        expect(isRouteTelemetryEnabled()).toBe(false);

        await request(buildApp()).get('/ping/abc');
        const summary = getRouteTelemetrySummary();
        expect(summary.enabled).toBe(false);
        expect(summary.routeCount).toBe(0);
        expect(summary.routes).toEqual([]);
    });

    test('counts (method, routePath) only when the flag is true', async () => {
        process.env.ENABLE_ROUTE_TELEMETRY = 'true';
        expect(isRouteTelemetryEnabled()).toBe(true);

        const app = buildApp();
        await request(app).get('/ping/one');
        await request(app).get('/ping/two');

        const summary = getRouteTelemetrySummary();
        expect(summary.enabled).toBe(true);
        expect(summary.routeCount).toBe(1);
        expect(summary.routes[0]).toMatchObject({
            method: 'GET',
            routePath: '/ping/:id',
            count: 2,
        });
        expect(typeof summary.routes[0].lastHitAt).toBe('string');
        expect(Number.isNaN(Date.parse(summary.routes[0].lastHitAt))).toBe(false);
    });

    test('admin summary handler returns the read-only snapshot', async () => {
        process.env.ENABLE_ROUTE_TELEMETRY = 'true';
        const app = express();
        app.use(serverTiming);
        app.use(routeTelemetry);
        app.get('/ping/:id', (_req, res) => res.json({ ok: true }));
        app.use('/admin/route-telemetry', require('../../routes/api/admin/route-telemetry'));

        await request(app).get('/ping/xyz');
        const res = await request(app).get('/admin/route-telemetry');
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data.enabled).toBe(true);
        expect(res.body.data.routes.some((row) => row.routePath === '/ping/:id' && row.count === 1)).toBe(true);
        expect(res.headers['server-timing']).toMatch(/^app;dur=/);
    });

    test('unmatched routes bucket into __UNMATCHED__ so 404 scans cannot grow the Map', async () => {
        process.env.ENABLE_ROUTE_TELEMETRY = 'true';
        const app = buildApp();

        await request(app).get('/scan-one');
        await request(app).get('/scan-two');
        await request(app).get('/scan-three');

        const summary = getRouteTelemetrySummary();
        expect(summary.routeCount).toBe(1);
        expect(summary.routes[0]).toMatchObject({
            method: 'GET',
            routePath: UNMATCHED_ROUTE,
            count: 3,
        });
    });

    test('caps the hits Map at MAX_ROUTE_KEYS and buckets extras into __OVERFLOW__', async () => {
        process.env.ENABLE_ROUTE_TELEMETRY = 'true';
        const app = express();
        app.use(routeTelemetry);
        for (let i = 0; i < MAX_ROUTE_KEYS + 3; i += 1) {
            app.get(`/cap/${i}`, (_req, res) => res.end('ok'));
        }

        for (let i = 0; i < MAX_ROUTE_KEYS + 3; i += 1) {
            await request(app).get(`/cap/${i}`);
        }

        const summary = getRouteTelemetrySummary();
        expect(summary.routeCount).toBe(MAX_ROUTE_KEYS + 1);
        expect(summary.routes.some((row) => row.routePath === OVERFLOW_ROUTE && row.count === 3)).toBe(true);
    });
});
