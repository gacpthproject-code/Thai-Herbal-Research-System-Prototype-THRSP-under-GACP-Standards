'use strict';

const {
    percentile,
    parseServerTiming,
    summarizeLatencies,
    compareReports,
    speedupRatio,
} = require('../../../../scripts/qa/benchmark-stats');

describe('benchmark harness stats and parsing', () => {
    test('percentile interpolates p50/p95/p99 on a sorted sample', () => {
        const samples = [10, 20, 30, 40, 50];
        expect(percentile(samples, 50)).toBe(30);
        expect(percentile(samples, 0)).toBe(10);
        expect(percentile(samples, 100)).toBe(50);
        expect(percentile([], 95)).toBeNull();
    });

    test('summarizeLatencies reports ordered percentiles', () => {
        const summary = summarizeLatencies([40, 10, 30, 20]);
        expect(summary.count).toBe(4);
        expect(summary.min).toBe(10);
        expect(summary.max).toBe(40);
        expect(summary.p50).toBe(25);
    });

    test('parseServerTiming reads app;dur and db;dur', () => {
        expect(parseServerTiming('app;dur=12.5, db;dur=3.25')).toEqual({
            appDurMs: 12.5,
            dbDurMs: 3.25,
            raw: 'app;dur=12.5, db;dur=3.25',
        });
        expect(parseServerTiming(null)).toEqual({
            appDurMs: null,
            dbDurMs: null,
            raw: null,
        });
    });

    test('compareReports prints speedup as before/after', () => {
        const before = { routes: { '/health': { latencyMs: { p50: 100, p95: 200, p99: 300 } } } };
        const after = { routes: { '/health': { latencyMs: { p50: 50, p95: 100, p99: 150 } } } };
        expect(compareReports(before, after)['/health']).toEqual({
            p50: 2,
            p95: 2,
            p99: 2,
        });
        expect(speedupRatio(80, 0)).toBeNull();
    });
});
