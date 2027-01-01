#!/usr/bin/env node
/**
 * Public-read benchmark harness.
 *
 *   BASE_URL=https://demo.gacpth.com node scripts/qa/benchmark-harness.mjs
 *   node scripts/qa/benchmark-harness.mjs --compare before.json after.json
 */

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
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

function resolveUrl(baseUrl, route) {
    return new URL(route, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`).toString();
}

function headerValue(headers, name) {
    const value = headers[name] ?? headers[name.toLowerCase()];
    return Array.isArray(value) ? value[0] : (value || null);
}

function requestGet(url, headers = {}) {
    const parsed = new URL(url);
    const lib = parsed.protocol === 'https:' ? https : http;
    return new Promise((resolve, reject) => {
        const req = lib.request(parsed, { method: 'GET', headers }, (res) => {
            const chunks = [];
            res.on('data', (chunk) => chunks.push(chunk));
            res.on('end', () => {
                resolve({
                    status: res.statusCode,
                    headers: res.headers,
                    body: Buffer.concat(chunks),
                });
            });
        });
        req.on('error', reject);
        req.end();
    });
}

async function timedGet(url, headers = {}) {
    const started = process.hrtime.bigint();
    // Use node:http/https so the client does not add Cache-Control: no-cache
    // or Pragma, which makes demo answer 200 even when If-None-Match matches.
    const response = await requestGet(url, headers);
    const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
    return {
        status: response.status,
        elapsedMs,
        etag: headerValue(response.headers, 'etag'),
        serverTiming: parseServerTiming(headerValue(response.headers, 'server-timing')),
        bytes: response.body.byteLength,
        body: response.body,
    };
}

function parseJsonBody(sample) {
    if (!sample?.body || sample.body.byteLength === 0) {
        return null;
    }
    try {
        return JSON.parse(sample.body.toString('utf8'));
    } catch {
        return null;
    }
}

export async function fetchTargetBuild(baseUrl) {
    const url = resolveUrl(baseUrl, '/api/health');
    try {
        const sample = await timedGet(url);
        const payload = parseJsonBody(sample) || {};
        return {
            url,
            status: sample.status,
            version: payload.version ?? null,
            revision: payload.revision ?? null,
            builtAt: payload.builtAt ?? null,
        };
    } catch (error) {
        return {
            url,
            status: null,
            version: null,
            revision: null,
            builtAt: null,
            error: error instanceof Error ? error.message : String(error),
        };
    }
}

export async function measureRoute(baseUrl, route, warmup, runs) {
    const url = resolveUrl(baseUrl, route);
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
    let etag = null;
    const appDurs = [];
    const dbDurs = [];

    for (let i = 0; i < runs; i += 1) {
        try {
            const sample = await timedGet(url);
            samples.push(sample.elapsedMs);
            if (sample.status < 200 || sample.status >= 300) {
                non2xx += 1;
            }
            if (sample.serverTiming.appDurMs != null) {
                appDurs.push(sample.serverTiming.appDurMs);
            }
            if (sample.serverTiming.dbDurMs != null) {
                dbDurs.push(sample.serverTiming.dbDurMs);
            }
            if (!etag && sample.status === 200 && sample.etag) {
                etag = sample.etag;
            }
        } catch {
            errors += 1;
        }
    }

    const revalidationSamples = [];
    let revalidationErrors = 0;
    let revalidated = 0;
    let revalidationRequests = 0;
    if (etag) {
        for (let i = 0; i < runs; i += 1) {
            revalidationRequests += 1;
            try {
                const conditional = await timedGet(url, { 'If-None-Match': etag });
                revalidationSamples.push(conditional.elapsedMs);
                if (conditional.status === 304) {
                    revalidated += 1;
                } else if (conditional.status < 200 || conditional.status >= 300) {
                    revalidationErrors += 1;
                }
            } catch {
                revalidationErrors += 1;
            }
        }
    }

    const revalidationRate = !etag || revalidationErrors > 0 || revalidationRequests === 0
        ? null
        : revalidated / revalidationRequests;

    return {
        url,
        latencyMs: summarizeLatencies(samples),
        errors,
        non2xx,
        etag,
        revalidationRate,
        revalidation: {
            etag,
            requests: revalidationRequests,
            errors: revalidationErrors,
            status304: revalidated,
            rate: revalidationRate,
            latencyMs: summarizeLatencies(revalidationSamples),
        },
        serverTiming: {
            app: summarizeLatencies(appDurs),
            db: summarizeLatencies(dbDurs),
        },
    };
}

export function formatRevalidationRate(row) {
    if (!row?.etag) {
        return 'n/a';
    }
    if ((row.revalidation?.errors || 0) > 0) {
        return 'error';
    }
    const rate = row.revalidation?.rate ?? row.revalidationRate;
    if (rate == null) {
        return 'n/a';
    }
    return `${(rate * 100).toFixed(0)}%`;
}

export function reportHasErrors(report) {
    if (report?.targetBuild?.error) {
        return true;
    }
    return Object.values(report?.routes || {}).some((row) => (
        (row.errors || 0) > 0
        || (row.non2xx || 0) > 0
        || (row.revalidation?.errors || 0) > 0
    ));
}

export function renderMarkdown(report) {
    const build = report.targetBuild || {};
    const lines = [
        `# Benchmark ${report.baseUrl}`,
        '',
        `Generated: ${report.generatedAt}`,
        `Warmup: ${report.warmup}  Runs: ${report.runs}`,
        `Target revision: ${build.revision || 'unknown'}`,
        `Target builtAt: ${build.builtAt || 'unknown'}`,
        `Target version: ${build.version || 'unknown'}`,
        '',
        '## Plain GET latency',
        '',
        '| Route | p50 ms | p95 ms | p99 ms | errors | non-2xx | 304 rate | app;dur p50 | db;dur p50 |',
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
    ];
    for (const [route, row] of Object.entries(report.routes)) {
        const fmt = (value) => (value == null ? '—' : Number(value).toFixed(2));
        lines.push(`| ${route} | ${fmt(row.latencyMs.p50)} | ${fmt(row.latencyMs.p95)} | ${fmt(row.latencyMs.p99)} | ${row.errors} | ${row.non2xx} | ${formatRevalidationRate(row)} | ${fmt(row.serverTiming.app.p50)} | ${fmt(row.serverTiming.db.p50)} |`);
    }
    lines.push('', '## Revalidation', '', '| Route | ETag | requests | 304 | errors | 304 rate | p50 ms | p95 ms | p99 ms |', '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const [route, row] of Object.entries(report.routes)) {
        const fmt = (value) => (value == null ? '—' : Number(value).toFixed(2));
        const revalidation = row.revalidation || {};
        lines.push(`| ${route} | ${revalidation.etag || '—'} | ${revalidation.requests ?? 0} | ${revalidation.status304 ?? 0} | ${revalidation.errors ?? 0} | ${formatRevalidationRate(row)} | ${fmt(revalidation.latencyMs?.p50)} | ${fmt(revalidation.latencyMs?.p95)} | ${fmt(revalidation.latencyMs?.p99)} |`);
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
        targetBuild: await fetchTargetBuild(args.baseUrl),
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
    if (reportHasErrors(report)) {
        process.exitCode = 1;
    }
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
