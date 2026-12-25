'use strict';

/**
 * Testing-team fixture for Phase 1B.
 *
 * Seeds:
 *   - certification standards WHO / THAI_GACP / ASEAN (FDA deactivated)
 *   - 6 herb species + cited (CITED) entries from seed-herbs
 *   - a handful of AI_DRAFT herb rows so coverage can show draftCount
 *   - sample FarmAuditChecklistItem NC rows when an audit checklist exists
 *
 * Run:
 *   node prisma/seed-phase1b-testing.js           # dry run
 *   node prisma/seed-phase1b-testing.js --apply   # write
 */

const { PrismaClient } = require('@prisma/client');
const { seedHerbs, SPECIES } = require('./seed-herbs');

const prisma = new PrismaClient();

const DRAFT_TITLES = [
    { herbCode: 'CANNABIS', title: 'ร่าง AI — ยังไม่ได้อ้างอิง', category: 'GENERAL' },
    { herbCode: 'TURMERIC', title: 'ร่าง AI — ปริมาณสารสำคัญโดยประมาณ', category: 'ACTIVE_COMPOUND' },
];

async function seedStandards(apply) {
    const codes = ['WHO', 'THAI_GACP', 'ASEAN'];
    if (!apply) {
        console.log(`standards: would upsert ${codes.join(', ')} and deactivate FDA`);
        return;
    }
    await prisma.certificationStandard.updateMany({
        where: { code: 'FDA' },
        data: { isActive: false },
    });
    for (const [i, code] of codes.entries()) {
        await prisma.certificationStandard.upsert({
            where: { code },
            update: { isActive: true },
            create: {
                code,
                name: code,
                nameTH: code,
                isActive: true,
                sortOrder: i + 1,
            },
        });
    }
}

async function seedDraftHerbs(apply) {
    if (!apply) {
        console.log(`draft herbs: would insert ${DRAFT_TITLES.length} AI_DRAFT rows`);
        return;
    }
    for (const row of DRAFT_TITLES) {
        const species = await prisma.herbSpecies.findUnique({ where: { code: row.herbCode } });
        if (!species) { continue; }
        const existing = await prisma.herbKnowledgeEntry.findFirst({
            where: { herbCode: row.herbCode, title: row.title },
        });
        if (existing) { continue; }
        await prisma.herbKnowledgeEntry.create({
            data: {
                herbCode: row.herbCode,
                speciesId: species.id,
                category: row.category,
                title: row.title,
                content: 'เนื้อหาร่างสำหรับทีมทดสอบ — ไม่นับใน KPI ≥300',
                verificationStatus: 'AI_DRAFT',
                source: 'AI_DRAFT',
            },
        });
    }
}

async function seedSampleAuditNc(apply) {
    const audit = await prisma.auditChecklist.findFirst({
        where: { isDeleted: false },
        orderBy: { createdAt: 'desc' },
    });
    if (!audit) {
        console.log('audit NC: no AuditChecklist row present — skip sample NC items');
        return;
    }
    if (!apply) {
        console.log(`audit NC: would upsert sample CRITICAL/MAJOR FAIL items on audit ${audit.id}`);
        return;
    }
    const samples = [
        { itemCode: 'PHASE1B-NC-CRITICAL', ncSeverity: 'CRITICAL', isCritical: true },
        { itemCode: 'PHASE1B-NC-MAJOR', ncSeverity: 'MAJOR', isCritical: false },
    ];
    for (const sample of samples) {
        await prisma.farmAuditChecklistItem.upsert({
            where: { auditId_itemCode: { auditId: audit.id, itemCode: sample.itemCode } },
            update: {
                response: 'FAIL',
                ncSeverity: sample.ncSeverity,
                notes: 'Phase 1B testing fixture',
            },
            create: {
                auditId: audit.id,
                itemCode: sample.itemCode,
                section: 'PHASE1B',
                response: 'FAIL',
                notes: 'Phase 1B testing fixture',
                isCritical: sample.isCritical,
                maxPoints: 0,
                ncSeverity: sample.ncSeverity,
                recordedAt: new Date(),
            },
        });
    }
}

async function main() {
    const apply = process.argv.includes('--apply');
    console.log(apply ? 'Phase 1B testing seed (apply)' : 'Phase 1B testing seed (dry run)');
    await seedStandards(apply);
    await seedHerbs(prisma, { apply, log: console.log });
    console.log(`cited species: ${SPECIES.map((s) => s.code).join(', ')}`);
    await seedDraftHerbs(apply);
    await seedSampleAuditNc(apply);
}

main()
    .catch((err) => {
        console.error(err);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
