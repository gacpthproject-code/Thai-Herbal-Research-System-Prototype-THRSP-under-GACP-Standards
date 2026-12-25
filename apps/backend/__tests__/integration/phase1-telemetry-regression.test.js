'use strict';

/**
 * Phase 1C regression: Phase 0 telemetry hardening.
 *   - unmatched paths bucket to __UNMATCHED__
 *   - MAX_ROUTE_KEYS = 1000, extras land in __OVERFLOW__
 *   - Server-Timing appends `, app;dur=...` instead of overwriting
 */

const express = require('express');
const request = require('supertest');
const serverTiming = require('../../middleware/server-timing');
const {
    routeTelemetry,
    getRouteTelemetrySummary,
    resetRouteTelemetry,
    MAX_ROUTE_KEYS,
    UNMATCHED_ROUTE,
    OVERFLOW_ROUTE,
} = require('../../middleware/route-telemetry');

const ORIGINAL_FLAG = process.env.ENABLE_ROUTE_TELEMETRY;

afterEach(() => {
    resetRouteTelemetry();
    if (ORIGINAL_FLAG === undefined) {
        delete process.env.ENABLE_ROUTE_TELEMETRY;
    } else {
        process.env.ENABLE_ROUTE_TELEMETRY = ORIGINAL_FLAG;
    }
});

describe('Phase 1C telemetry hardening regression', () => {
    test('MAX_ROUTE_KEYS stays 1000 and unmatched/overflow sentinels stay named', () => {
        expect(MAX_ROUTE_KEYS).toBe(1000);
        expect(UNMATCHED_ROUTE).toBe('__UNMATCHED__');
        expect(OVERFLOW_ROUTE).toBe('__OVERFLOW__');
    });

    test('unmatched 404 scans collapse to a single __UNMATCHED__ bucket', async () => {
        process.env.ENABLE_ROUTE_TELEMETRY = 'true';
        const app = express();
        app.use(routeTelemetry);
        app.get('/known/:id', (_req, res) => res.json({ ok: true }));

        await request(app).get('/scan-one');
        await request(app).get('/scan-two');
        await request(app).get('/another-miss');
        await request(app).get('/known/abc');

        const summary = getRouteTelemetrySummary();
        const unmatched = summary.routes.find((row) => row.routePath === UNMATCHED_ROUTE);
        const known = summary.routes.find((row) => row.routePath === '/known/:id');
        expect(unmatched).toMatchObject({ method: 'GET', count: 3 });
        expect(known).toMatchObject({ method: 'GET', count: 1 });
        expect(summary.routes.filter((row) => row.routePath.startsWith('/scan'))).toEqual([]);
        expect(summary.routeCount).toBe(2);
    });

    test('the hits Map caps at MAX_ROUTE_KEYS and buckets extras into __OVERFLOW__', async () => {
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
        expect(summary.routes.filter((row) => row.routePath !== OVERFLOW_ROUTE)).toHaveLength(MAX_ROUTE_KEYS);
    });

    test('Server-Timing appends app;dur= onto a pre-existing string header', async () => {
        const app = express();
        app.use(serverTiming);
        app.get('/timed', (_req, res) => {
            res.setHeader('Server-Timing', 'db;dur=3.2');
            res.json({ ok: true });
        });

        const res = await request(app).get('/timed');
        expect(res.status).toBe(200);
        expect(res.headers['server-timing']).toMatch(/^db;dur=3\.2, app;dur=\d+(\.\d+)?$/);
        expect(res.headers['server-timing']).not.toMatch(/^app;dur=/);
    });

    test('Server-Timing appends app;dur= onto a pre-existing string-array header', async () => {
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

    test('a normal response still receives Server-Timing: app;dur=<ms>', async () => {
        const app = express();
        app.use(serverTiming);
        app.get('/ping', (_req, res) => res.json({ ok: true }));
        const res = await request(app).get('/ping');
        expect(res.status).toBe(200);
        expect(res.headers['server-timing']).toMatch(/^app;dur=\d+(\.\d+)?$/);
    });
});
