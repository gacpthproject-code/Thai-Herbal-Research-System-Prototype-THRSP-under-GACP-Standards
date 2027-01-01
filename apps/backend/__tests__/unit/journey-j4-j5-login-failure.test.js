'use strict';

const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');

const J4 = path.resolve(__dirname, '../../../../scripts/test/journey/agent-j4-document-review.js');
const J5 = path.resolve(__dirname, '../../../../scripts/test/journey/agent-j5-audit-workflow.js');

function startServer(loginStatus) {
    const server = http.createServer((req, res) => {
        if (req.url === '/api/auth/provider/login') {
            res.writeHead(loginStatus, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'unavailable' }));
            return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, data: [] }));
    });
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
            resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
        });
    });
}

function runAgent(script, baseUrl) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [script, baseUrl], {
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
        child.on('close', (code) => resolve({ code, stdout, stderr }));
    });
}

describe('J4 and J5 login transport failures', () => {
    let fake;

    afterEach(async () => {
        if (fake?.server) {
            await new Promise((resolve) => fake.server.close(resolve));
            fake = null;
        }
    });

    test.each([
        ['J4', J4],
        ['J5', J5],
    ])('%s exits non-zero and reports FAIL when provider login returns 500', async (_name, script) => {
        fake = await startServer(500);
        const result = await runAgent(script, fake.baseUrl);
        expect(result.code).not.toBe(0);
        expect(result.stdout).toMatch(/FAIL/);
        expect(result.stdout).not.toMatch(/fixture account absent/);
        expect(result.stdout).toMatch(/Failed:\s*[1-9]/);
    });
});
