'use strict';
/**
 * ต้นแบบ 5 (ก) — direct herb-content import, run INSIDE the backend container
 * against the target DB (used for the PROD import where the seeded API-admin
 * account does not exist). Idempotent: clears prior AI_DRAFT rows (never the
 * SEED_STARTER rows), then bulk-imports via the validated service.
 *
 * Phase 1B: AI_DRAFT imports are refused when NODE_ENV=production. KPI
 * coverage counts only CITED and SSRU_VERIFIED rows.
 *
 * Run (non-production):
 *   docker cp scripts/herb-content/import-direct.js gacp-backend:/app/apps/backend/_import.js
 *   docker exec -w /app/apps/backend gacp-backend node _import.js
 *   docker exec gacp-backend rm -f /app/apps/backend/_import.js
 */
const path = require('path');
const svc = require('../../services/herb-knowledge-service');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const DATA = path.join(__dirname, 'data');
const CODES = ['CANNABIS', 'TURMERIC', 'GINGER', 'BLACK_GALINGALE', 'PLAI', 'KRATOM'];

function assertAiDraftImportAllowed() {
    if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
        const err = new Error('AI_DRAFT herb imports are blocked in production; import CITED or SSRU_VERIFIED content only');
        err.code = 'AI_DRAFT_IMPORT_BLOCKED_IN_PRODUCTION';
        throw err;
    }
}

async function runImport() {
    assertAiDraftImportAllowed();
    for (const code of CODES) {
        const del = await prisma.herbKnowledgeEntry.deleteMany({
            where: { herbCode: code, verificationStatus: 'AI_DRAFT' },
        });
        const rows = require(path.join(DATA, `${code}.json`)).map((row) => ({
            ...row,
            verificationStatus: 'AI_DRAFT',
        }));
        const res = await svc.bulkImportEntries(code, rows, { actor: { id: 'content-import' } });
        console.log(`${code.padEnd(16)} cleared=${del.count} imported=${res.imported} skipped=${res.skipped}`);
    }
    const cov = await svc.getCoverageStats();
    console.log(`\nCOVERAGE meeting=${cov.herbsMeetingTarget}/${cov.totalHerbs} verified=${cov.totalVerified} draft=${cov.totalDraft} total=${cov.totalEntries}`);
    for (const h of cov.herbs) { console.log(`  ${h.code.padEnd(16)} verified=${h.verifiedCount} draft=${h.draftCount} ${h.meets300 ? 'OK' : 'LOW'}`); }
    await prisma.$disconnect();
    if (cov.herbsMeetingTarget !== cov.totalHerbs) { process.exit(2); }
}

if (require.main === module) {
    runImport().catch((e) => { console.error('FATAL', e.message); process.exit(1); });
}

module.exports = { assertAiDraftImportAllowed, runImport };
