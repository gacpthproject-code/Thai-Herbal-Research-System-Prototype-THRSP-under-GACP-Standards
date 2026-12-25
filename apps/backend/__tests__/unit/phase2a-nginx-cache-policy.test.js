'use strict';

/**
 * Phase 2A nginx cache policy: no blanket no-store on /_next/static or the
 * public catch-all; no-store remains on auth/admin/payment/dataset doors.
 */

const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.join(__dirname, '..', '..', '..', '..');

const CONFIGS = [
    path.join(REPO_ROOT, 'nginx', 'gacp.production.conf'),
    path.join(REPO_ROOT, 'docker', 'nginx', 'default.conf'),
    path.join(REPO_ROOT, 'nginx', 'nginx.local.conf'),
    path.join(REPO_ROOT, 'deploy', 'nginx', 'demo-host', 'etc', 'nginx', 'conf.d', 'demo.gacpth.com.conf'),
    path.join(REPO_ROOT, 'deploy', 'nginx', 'demo-host', 'opt', 'gacp-platform', 'nginx', 'gacp.production.conf'),
];

function read(file) {
    return fs.readFileSync(file, 'utf8');
}

function locationBody(text, header) {
    const start = text.indexOf(header);
    if (start === -1) {
        return null;
    }
    let depth = 0;
    for (let i = text.indexOf('{', start); i < text.length; i += 1) {
        if (text[i] === '{') { depth += 1; }
        if (text[i] === '}') { depth -= 1; }
        if (depth === 0) { return text.slice(start, i + 1); }
    }
    return null;
}

describe('nginx cache policy', () => {
    test.each(CONFIGS)('%s caches /_next/static as immutable', (file) => {
        const conf = read(file);
        const block = locationBody(conf, 'location /_next/static/');
        expect(block).toBeTruthy();
        expect(block).toMatch(/Cache-Control\s+"public, max-age=31536000, immutable"/);
        expect(block).not.toMatch(/no-store/);
    });

    test.each(CONFIGS)('%s does not blanket no-store the public catch-all', (file) => {
        const conf = read(file);
        const matches = [...conf.matchAll(/location \/ \{/g)];
        expect(matches.length).toBeGreaterThan(0);
        const last = matches[matches.length - 1];
        const block = locationBody(conf.slice(last.index), 'location / {');
        expect(block).toBeTruthy();
        expect(block).not.toMatch(/Cache-Control\s+"no-store/);
    });

    test.each(CONFIGS)('%s keeps no-store on auth, admin, payments, and datasets', (file) => {
        const conf = read(file);
        for (const prefix of ['/api/auth/', '/api/admin/', '/api/payments/', '/api/datasets/']) {
            const block = locationBody(conf, `location ${prefix}`)
                || locationBody(conf, 'location ~ ^/api/auth/');
            expect(block).toBeTruthy();
            expect(block).toMatch(/Cache-Control\s+"no-store, no-cache, must-revalidate"/);
        }
    });

    test.each([
        path.join(REPO_ROOT, 'nginx', 'gacp.production.conf'),
        path.join(REPO_ROOT, 'docker', 'nginx', 'default.conf'),
        path.join(REPO_ROOT, 'nginx', 'nginx.local.conf'),
        path.join(REPO_ROOT, 'deploy', 'nginx', 'demo-host', 'opt', 'gacp-platform', 'nginx', 'gacp.production.conf'),
    ])('%s keeps gzip enabled', (file) => {
        expect(read(file)).toMatch(/gzip\s+on;/);
    });
});
