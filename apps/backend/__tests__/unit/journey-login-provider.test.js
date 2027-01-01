'use strict';

const http = require('node:http');
const path = require('node:path');

function startLoginServer(handler) {
    const server = http.createServer(handler);
    return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
            resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
        });
    });
}

function loadHelper(baseUrl) {
    jest.resetModules();
    process.argv[2] = baseUrl;
    return require(path.resolve(__dirname, '../../../../scripts/test/journey/journey-helper.js'));
}

describe('loginProvider classification', () => {
    let fake;

    afterEach(async () => {
        if (fake?.server) {
            await new Promise((resolve) => fake.server.close(resolve));
            fake = null;
        }
    });

    test('returns a token on a successful provider login', async () => {
        fake = await startLoginServer((req, res) => {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, data: { token: 'provider-token' } }));
        });
        const helper = loadHelper(fake.baseUrl);
        await expect(helper.loginProvider('1111111111111')).resolves.toMatchObject({
            ok: true,
            token: 'provider-token',
            reason: null,
        });
    });

    test('classifies USER_NOT_FOUND as not_found', async () => {
        fake = await startLoginServer((req, res) => {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, code: 'USER_NOT_FOUND' }));
        });
        const helper = loadHelper(fake.baseUrl);
        await expect(helper.loginProvider('1111111111111')).resolves.toMatchObject({
            ok: false,
            reason: 'not_found',
            status: 401,
        });
    });

    test('classifies INVALID_PASSWORD as invalid_credentials', async () => {
        fake = await startLoginServer((req, res) => {
            res.writeHead(401, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, code: 'INVALID_PASSWORD' }));
        });
        const helper = loadHelper(fake.baseUrl);
        await expect(helper.loginProvider('1111111111111')).resolves.toMatchObject({
            ok: false,
            reason: 'invalid_credentials',
            status: 401,
        });
    });

    test('throws on HTTP 500 instead of treating it as a missing account', async () => {
        fake = await startLoginServer((req, res) => {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: false, error: 'boom' }));
        });
        const helper = loadHelper(fake.baseUrl);
        await expect(helper.loginProvider('1111111111111')).rejects.toMatchObject({
            kind: 'server',
            status: 500,
        });
    });

    test('throws on a transport failure', async () => {
        const helper = loadHelper('http://127.0.0.1:1');
        await expect(helper.loginProvider('1111111111111')).rejects.toMatchObject({
            kind: 'transport',
        });
    });
});
