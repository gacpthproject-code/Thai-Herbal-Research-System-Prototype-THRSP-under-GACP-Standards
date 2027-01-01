'use strict';

const http = require('node:http');
const { spawn } = require('node:child_process');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const HARNESS = path.resolve(__dirname, '../../../../scripts/qa/benchmark-harness.mjs');
const ETAG = 'W/"bench-etag"';

function startFakeTarget() {
    const seen = {
        revalidations: 0,
        noCacheRevalidations: 0,
        pragmaRevalidations: 0,
    };
    const server = http.createServer((req, res) => {
        if (req.url === '/api/health') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({
                success: true,
                version: '3.0.0',
                revision: '14a2519dbac4433dc78b1ee313aaf04c5202a5f5',
                builtAt: '2026-11-08T08:01:34Z',
            }));
            return;
        }
        if (req.url === '/cached' || req.url === '/reval-500' || req.url === '/reval-drop') {
            const cacheControl = String(req.headers['cache-control'] || '');
            const pragma = String(req.headers.pragma || '');
            const inm = req.headers['if-none-match'];
            if (inm) {
                seen.revalidations += 1;
                if (cacheControl.includes('no-cache')) {
                    seen.noCacheRevalidations += 1;
                }
                if (pragma) {
                    seen.pragmaRevalidations += 1;
                }
                if (req.url === '/reval-500') {
                    res.writeHead(500, { 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ error: 'boom' }));
                    return;
                }
                if (req.url === '/reval-drop') {
                    req.socket.destroy();
                    return;
                }
                if (cacheControl.includes('no-cache')) {
                    res.writeHead(200, { ETag: ETAG, 'Content-Type': 'application/json' });
                    res.end(JSON.stringify({ ok: true }));
                    return;
                }
                if (inm === ETAG) {
                    res.writeHead(304, { ETag: ETAG });
                    res.end();
                    return;
                }
            }
            res.writeHead(200, { ETag: ETAG, 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
            return;
        }
        if (req.url === '/no-etag') {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ ok: true }));
            return;
        }
        res.writeHead(404);
        res.end();
    });
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            resolve({ server, seen, baseUrl: `http://127.0.0.1:${port}` });
        });
    });
}

function runHarness(args) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [HARNESS, ...args], {
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => {
            stdout += chunk;
        });
        child.stderr.on('data', (chunk) => {
            stderr += chunk;
        });
        child.on('error', reject);
        child.on('close', (code) => {
            resolve({ code, stdout, stderr });
        });
    });
}

describe('benchmark harness revalidation', () => {
    let fake;
    let outDir;

    beforeEach(async () => {
        fake = await startFakeTarget();
        outDir = await mkdtemp(path.join(os.tmpdir(), 'qa-benchmark-'));
    });

    afterEach(async () => {
        await new Promise((resolve) => fake.server.close(resolve));
        await rm(outDir, { recursive: true, force: true });
    });

    test('counts 304s from If-None-Match revalidation and records the target revision', async () => {
        const result = await runHarness([
            '--base-url', fake.baseUrl,
            '--routes', '/cached',
            '--warmup', '0',
            '--runs', '3',
            '--out', outDir,
        ]);
        expect(result.code).toBe(0);

        const report = JSON.parse(await readFile(path.join(outDir, 'benchmark.json'), 'utf8'));
        const markdown = await readFile(path.join(outDir, 'benchmark.md'), 'utf8');
        const row = report.routes['/cached'];

        expect(report.targetBuild).toMatchObject({
            revision: '14a2519dbac4433dc78b1ee313aaf04c5202a5f5',
            builtAt: '2026-11-08T08:01:34Z',
            version: '3.0.0',
        });
        expect(row.etag).toBe(ETAG);
        expect(row.latencyMs.count).toBe(3);
        expect(row.revalidation.requests).toBe(3);
        expect(row.revalidation.status304).toBe(3);
        expect(row.revalidation.rate).toBe(1);
        expect(row.revalidation.latencyMs.count).toBe(3);
        expect(fake.seen.revalidations).toBe(3);
        expect(fake.seen.noCacheRevalidations).toBe(0);
        expect(fake.seen.pragmaRevalidations).toBe(0);
        expect(markdown).toContain('Target revision: 14a2519dbac4433dc78b1ee313aaf04c5202a5f5');
        expect(markdown).toContain('Target builtAt: 2026-11-08T08:01:34Z');
        expect(markdown).toContain('| /cached |');
        expect(markdown).toContain(`| /cached | ${ETAG} | 3 | 3 | 0 | 100% |`);
    });

    test('reports n/a instead of 0% when a route returns no ETag', async () => {
        const result = await runHarness([
            '--base-url', fake.baseUrl,
            '--routes', '/no-etag',
            '--warmup', '0',
            '--runs', '2',
            '--out', outDir,
        ]);
        expect(result.code).toBe(0);
        const report = JSON.parse(await readFile(path.join(outDir, 'benchmark.json'), 'utf8'));
        const markdown = await readFile(path.join(outDir, 'benchmark.md'), 'utf8');
        expect(report.routes['/no-etag'].etag).toBeNull();
        expect(report.routes['/no-etag'].revalidationRate).toBeNull();
        expect(report.routes['/no-etag'].revalidation.rate).toBeNull();
        expect(markdown).toContain('| /no-etag |');
        expect(markdown).toMatch(/\| \/no-etag \|[^\n]*\| n\/a \|/);
        expect(markdown).toContain('| /no-etag | — | 0 | 0 | 0 | n/a |');
    });

    test('counts revalidation 500s as errors and exits non-zero', async () => {
        const result = await runHarness([
            '--base-url', fake.baseUrl,
            '--routes', '/reval-500',
            '--warmup', '0',
            '--runs', '2',
            '--out', outDir,
        ]);
        expect(result.code).not.toBe(0);
        const report = JSON.parse(await readFile(path.join(outDir, 'benchmark.json'), 'utf8'));
        const markdown = await readFile(path.join(outDir, 'benchmark.md'), 'utf8');
        expect(report.routes['/reval-500'].revalidation.errors).toBe(2);
        expect(report.routes['/reval-500'].revalidation.rate).toBeNull();
        expect(markdown).toContain('| /reval-500 |');
        expect(markdown).toMatch(/\| \/reval-500 \|[^\n]*\| error \|/);
        expect(markdown).not.toMatch(/\| \/reval-500 \|[^\n]*\| 100% \|/);
    });

    test('records a network failure on the revalidation leg in both JSON and Markdown', async () => {
        const result = await runHarness([
            '--base-url', fake.baseUrl,
            '--routes', '/reval-drop',
            '--warmup', '0',
            '--runs', '2',
            '--out', outDir,
        ]);
        expect(result.code).not.toBe(0);
        const report = JSON.parse(await readFile(path.join(outDir, 'benchmark.json'), 'utf8'));
        const markdown = await readFile(path.join(outDir, 'benchmark.md'), 'utf8');
        expect(report.routes['/reval-drop'].revalidation.errors).toBe(2);
        expect(report.routes['/reval-drop'].revalidation.rate).toBeNull();
        expect(markdown).toMatch(/\| \/reval-drop \|[^\n]*\| error \|/);
        expect(markdown).not.toMatch(/\| \/reval-drop \|[^\n]*\| 100% \|/);
    });
});
