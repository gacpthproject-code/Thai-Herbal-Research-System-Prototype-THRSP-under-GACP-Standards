#!/usr/bin/env node
/**
 * Public-read benchmark harness.
 *
 *   BASE_URL=https://demo.gacpth.com node scripts/qa/benchmark-harness.mjs
 *   node scripts/qa/benchmark-harness.mjs --compare before.json after.json
 */

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const stats = require('./benchmark-stats.js');
const { parseServerTiming, summarizeLatencies, compareReports } = stats;

export const percentile = stats.percentile;
export const speedupRatio = stats.speedupRatio;
export { parseServerTiming, summarizeLatencies, compareReports };

export const DEFAULT_ROUTES = [
    '/health',
    '/api/health',
    '/api/herbs/coverage',
    '/api/herbs',
    '/api/master-data',
    '/trace',
    '/verify',
    '/api/public/verify/UNKNOWN',
];

function parseArgs(argv) {
    const args = {
        baseUrl: process.env.BASE_URL || 'http://127.0.0.1:8000',
        routes: [...DEFAULT_ROUTES],
        warmup: 2,
        runs: 10,
        outDir: 'reports/qa-benchmark',
        compare: null,
    };
    for (let i = 0; i < argv.length; i += 1) {
        const token = argv[i];
        if (token === '--compare') {
            args.compare = [argv[i + 1], argv[i + 2]];
            i += 2;
        } else if (token === '--base-url') {
            args.baseUrl = argv[++i];
        } else if (token === '--routes') {
            args.routes = String(argv[++i]).split(',').map((item) => item.trim()).filter(Boolean);
        } else if (token === '--warmup') {
            args.warmup = Number(argv[++i]);
        } else if (token === '--runs') {
            args.runs = Number(argv[++i]);
        } else if (token === '--out') {
            args.outDir = argv[++i];
        } else if (token === '--help' || token === '-h') {
            args.help = true;
        }
    }
    return args;
}

async function timedGet(url, headers = {}) {
    const started = process.hrtime.bigint();
    const response = await fetch(url, { headers, redirect: 'manual' });
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    const body = await response.arrayBuffer();
    return {
        status: response.status,
        elapsedMs,
        etag: response.headers.get('etag'),
        serverTiming: parseServerTiming(response.headers.get('server-timing')),
        bytes: body.byteLength,
    };
}

async function measureRoute(baseUrl, route, warmup, runs) {
    const url = new URL(route, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`).toString();
    for (let i = 0; i < warmup; i += 1) {
        try {
            await timedGet(url);
        } catch {
            // Warmup failures still count in the measured runs.
        }
    }

    const samples = [];
    let errors = 0;
    let non2xx = 0;
    let etagHits = 0;
    let revalidated = 0;
    const appDurs = [];
    const dbDurs = [];

    for (let i = 0; i < runs; i += 1) {
        try {
            const first = await timedGet(url);
            samples.push(first.elapsedMs);
            if (first.status < 200 || first.status >= 300) {
                non2xx += 1;
            }
            if (first.serverTiming.appDurMs != null) {
                appDurs.push(first.serverTiming.appDurMs);
            }
            if (first.serverTiming.dbDurMs != null) {
                dbDurs.push(first.serverTiming.dbDurMs);
            }
            if (first.etag) {
                etagHits += 1;
                const conditional = await timedGet(url, { 'If-None-Match': first.etag });
                if (conditional.status === 304) {
                    revalidated += 1;
                }
            }
        } catch {
            errors += 1;
        }
    }

    return {
        url,
        latencyMs: summarizeLatencies(samples),
        errors,
        non2xx,
        etagResponses: etagHits,
        revalidated304: revalidated,
        revalidationRate: etagHits === 0 ? 0 : revalidated / etagHits,
        serverTiming: {
            app: summarizeLatencies(appDurs),
            db: summarizeLatencies(dbDurs),
        },
    };
}

function renderMarkdown(report) {
    const lines = [
        `# Benchmark ${report.baseUrl}`,
        '',
        `Generated: ${report.generatedAt}`,
        `Warmup: ${report.warmup}  Runs: ${report.runs}`,
        '',
        '| Route | p50 ms | p95 ms | p99 ms | errors | non-2xx | 304 rate | app;dur p50 | db;dur p50 |',
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ];
    for (const [route, row] of Object.entries(report.routes)) {
        const fmt = (value) => (value == null ? '—' : Number(value).toFixed(2));
        lines.push(`| ${route} | ${fmt(row.latencyMs.p50)} | ${fmt(row.latencyMs.p95)} | ${fmt(row.latencyMs.p99)} | ${row.errors} | ${row.non2xx} | ${(row.revalidationRate * 100).toFixed(0)}% | ${fmt(row.serverTiming.app.p50)} | ${fmt(row.serverTiming.db.p50)} |`);
    }
    lines.push('');
    return lines.join('\n');
}

async function runBenchmark(args) {
    const report = {
        baseUrl: args.baseUrl,
        generatedAt: new Date().toISOString(),
        warmup: args.warmup,
        runs: args.runs,
        routes: {},
    };
    for (const route of args.routes) {
        report.routes[route] = await measureRoute(args.baseUrl, route, args.warmup, args.runs);
    }
    await mkdir(args.outDir, { recursive: true });
    const jsonPath = path.join(args.outDir, 'benchmark.json');
    const mdPath = path.join(args.outDir, 'benchmark.md');
    await writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    const markdown = renderMarkdown(report);
    await writeFile(mdPath, markdown);
    process.stdout.write(markdown);
    return report;
}

async function runCompare(beforePath, afterPath) {
    const before = JSON.parse(await readFile(beforePath, 'utf8'));
    const after = JSON.parse(await readFile(afterPath, 'utf8'));
    const comparison = compareReports(before, after);
    const lines = ['# Speedup ratios (before / after; >1 means faster)', ''];
    for (const [route, ratios] of Object.entries(comparison)) {
        const fmt = (value) => (value == null ? '—' : `${value.toFixed(3)}x`);
        lines.push(`${route}: p50 ${fmt(ratios.p50)}  p95 ${fmt(ratios.p95)}  p99 ${fmt(ratios.p99)}`);
    }
    const text = `${lines.join('\n')}\n`;
    process.stdout.write(text);
    return comparison;
}

function printHelp() {
    process.stdout.write(`Usage:
  BASE_URL=https://demo.gacpth.com node scripts/qa/benchmark-harness.mjs [--routes /a,/b] [--warmup 2] [--runs 10] [--out reports/qa-benchmark]
  node scripts/qa/benchmark-harness.mjs --compare before.json after.json
`);
}

const isDirectRun = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
        printHelp();
    } else if (args.compare) {
        await runCompare(args.compare[0], args.compare[1]);
    } else {
        await runBenchmark(args);
    }
}
