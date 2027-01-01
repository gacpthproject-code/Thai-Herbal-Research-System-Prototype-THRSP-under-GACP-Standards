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
        if (req.url === '/cached') {
            const cacheControl = String(req.headers['cache-control'] || '');
            const inm = req.headers['if-none-match'];
            if (inm) {
                seen.revalidations += 1;
                if (cacheControl.includes('no-cache')) {
                    seen.noCacheRevalidations += 1;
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
        expect(markdown).toContain('Target revision: 14a2519dbac4433dc78b1ee313aaf04c5202a5f5');
        expect(markdown).toContain('Target builtAt: 2026-11-08T08:01:34Z');
        expect(markdown).toContain('| /cached |');
        expect(markdown).toContain(`| /cached | ${ETAG} | 3 | 3 | 100% |`);
    });
});
