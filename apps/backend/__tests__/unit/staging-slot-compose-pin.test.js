'use strict';

/**
 * After compose consolidation the repo keeps two canonical files:
 * docker-compose.yml (local/dev + isolated test profile) and
 * docker-compose.prod.yml (production). Neither may carry GACP_DEPLOY_SLOT,
 * which previously enabled the staging mock IdP.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

describe('GACP_DEPLOY_SLOT placement', () => {
    test('canonical compose files are the only root compose files', () => {
        const files = fs.readdirSync(ROOT).filter((f) => /^docker-compose.*.yml$/.test(f)).sort();
        expect(files).toEqual(['docker-compose.prod.yml', 'docker-compose.yml']);
    });

    test('NO remaining compose file carries the staging mock-IdP marker', () => {
        const files = fs.readdirSync(ROOT).filter((f) => /^docker-compose.*.yml$/.test(f));
        expect(files.length).toBeGreaterThan(0);
        for (const f of files) {
            expect({ file: f, hasMarker: /GACP_DEPLOY_SLOT/.test(read(f)) })
                .toEqual({ file: f, hasMarker: false });
        }
    });
});
