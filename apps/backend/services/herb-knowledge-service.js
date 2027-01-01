'use strict';

/**
 * Herb Knowledge Service — สัญญา C05F680149 ต้นแบบที่ 5
 * "ฐานข้อมูลสมุนไพรไทย 6 ฐานข้อมูล" (KPI A7: ≥300 รายการ/ฐาน + API).
 *
 * Global reference master data (mirrors admin/plants.js over PlantSpecies):
 * HerbSpecies + HerbKnowledgeEntry have NO organizationId — องค์ความรู้สมุนไพร
 * ใช้ร่วมทุก tenant, อ่านผ่าน public API, เขียนเฉพาะ ADMIN. Errors carry
 * .statusCode/.code at the throw site (sendServiceError-safe).
 *
 * Content: cited entries loaded by prisma/seed-herbs.js (each `source` is
 * "<document> · <url> · เข้าถึง <date>"), plus anything staff add or bulk-import
 * (validated per row, best-effort load). herbCode is a scalar FK (referenced
 * field @unique), written directly, not through a nested connect.
 */

const { z } = require('zod');
const { prisma } = require('./prisma-database');
const logger = require('../shared/logger');

const CATEGORIES = Object.freeze([
    'VARIETY', 'ACTIVE_COMPOUND', 'CULTIVATION', 'HARVEST',
    'PROCESSING', 'DISEASE', 'LEGAL', 'GENERAL',
]);

const KPI_TARGET_PER_HERB = 300;

const VERIFIED_STATUSES = Object.freeze(['CITED', 'SSRU_VERIFIED']);
const VERIFIED = Object.freeze({ verificationStatus: { in: [...VERIFIED_STATUSES] } });
const DRAFT = Object.freeze({ verificationStatus: 'AI_DRAFT' });
const SSRU_VERIFIED = 'SSRU_VERIFIED';

// A cited entry names a document someone can open: "<document> · <url> · เข้าถึง <date>".
const CITED = Object.freeze({ source: { contains: '://' } });
const MAX_PAGE_SIZE = 200;
const MAX_IMPORT_ROWS = 2000; // cap one bulk-import request (unbounded createMany guard)

function httpError(statusCode, code, message) {
    const err = new Error(message);
    err.statusCode = statusCode;
    err.code = code;
    return err;
}

const MAX_CONTENT_LEN = 20000; // อัปเปอร์บาวด์ต่อ 1 record ความรู้ (กัน blob โต)

const entrySchema = z.object({
    category: z.enum(CATEGORIES),
    title: z.string().trim().min(1).max(500),
    content: z.string().trim().min(1).max(MAX_CONTENT_LEN),
    valueNumber: z.union([z.number(), z.null()]).optional(),
    unit: z.string().trim().max(50).optional(),
    source: z.string().trim().max(500).optional(),
    sortOrder: z.number().int().optional(),
});

// PATCH = partial ของ entry (omit category ไป handle เอง เพราะต้อง normalize เป็น
// upper-case ก่อน enum-check) + isActive ที่ create ไม่มีแต่ update ใช้.
const entryPatchSchema = entrySchema.omit({ category: true }).partial().extend({
    isActive: z.boolean().optional(),
});

function normalizeCode(code) {
    return String(code || '').trim().toUpperCase();
}

/**
 * Parse a caller-supplied verification timestamp. Accepts a Date, a finite
 * epoch number, or a date/time string that Date can parse. Invalid values
 * return null so the SSRU_VERIFIED guard can fail closed.
 */
function parseVerifiedAt(value) {
    if (value instanceof Date) {
        return Number.isNaN(value.getTime()) ? null : value;
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    if (typeof value === 'string' && value.trim()) {
        const parsed = new Date(value);
        return Number.isNaN(parsed.getTime()) ? null : parsed;
    }
    return null;
}

function nonEmptyVerifiedBy(value) {
    return typeof value === 'string' && value.trim() ? value.trim() : '';
}

/**
 * Callers MUST NOT stamp SSRU_VERIFIED unless both verifiedBy (non-empty
 * string) and verifiedAt (valid date/timestamp) are present. Missing proof
 * is a 400. The service never silently accepts an unverified SSRU_VERIFIED write.
 */
function assertSsruVerifiedClaim(payload) {
    if (payload?.verificationStatus !== SSRU_VERIFIED) {
        return null;
    }
    const verifiedBy = nonEmptyVerifiedBy(payload.verifiedBy);
    const verifiedAt = parseVerifiedAt(payload.verifiedAt);
    if (!verifiedBy || !verifiedAt) {
        throw httpError(
            400,
            'HERB_SSRU_VERIFIED_INCOMPLETE',
            'verificationStatus SSRU_VERIFIED requires a non-empty verifiedBy and a valid verifiedAt',
        );
    }
    return { verificationStatus: SSRU_VERIFIED, verifiedBy, verifiedAt };
}

function resolveCreateVerification(payload, source) {
    const ssru = assertSsruVerifiedClaim(payload);
    if (ssru) {
        return ssru;
    }
    const verificationStatus = payload?.verificationStatus
        || (source && String(source).includes('://') ? 'CITED' : 'AI_DRAFT');
    return { verificationStatus, verifiedBy: null, verifiedAt: null };
}

async function _getSpeciesOr404(code) {
    const normalized = normalizeCode(code);
    const species = await prisma.herbSpecies.findUnique({ where: { code: normalized } });
    if (!species) {
        throw httpError(404, 'HERB_NOT_FOUND', `Unknown herb species: ${normalized}`);
    }
    return species;
}

async function citedCountsByHerb() {
    const grouped = await prisma.herbKnowledgeEntry.groupBy({
        by: ['herbCode'], where: { isActive: true, ...VERIFIED }, _count: { _all: true },
    });
    return new Map(grouped.map(g => [g.herbCode, g._count?._all ?? 0]));
}

async function draftCountsByHerb() {
    const grouped = await prisma.herbKnowledgeEntry.groupBy({
        by: ['herbCode'], where: { isActive: true, ...DRAFT }, _count: { _all: true },
    });
    return new Map(grouped.map(g => [g.herbCode, g._count?._all ?? 0]));
}

async function listSpecies({ activeOnly = false } = {}) {
    const [species, cited] = await Promise.all([
        prisma.herbSpecies.findMany({
            where: activeOnly ? { isActive: true } : {},
            select: {
                id: true, code: true, nameTH: true, nameEN: true, scientificName: true,
                familyName: true, isPrimary: true, isControlled: true, isActive: true,
                sortOrder: true, description: true,
                _count: { select: { entries: true } },
            },
            orderBy: { sortOrder: 'asc' },
        }),
        citedCountsByHerb(),
    ]);
    return species.map(({ _count, ...rest }) => ({
        ...rest, entryCount: _count?.entries ?? 0, citedCount: cited.get(rest.code) ?? 0,
    }));
}

async function getSpecies(code) {
    const normalized = normalizeCode(code);
    const species = await prisma.herbSpecies.findUnique({
        where: { code: normalized },
        include: { _count: { select: { entries: true } } },
    });
    if (!species) {
        throw httpError(404, 'HERB_NOT_FOUND', `Unknown herb species: ${normalized}`);
    }
    const { _count, ...rest } = species;
    const citedCount = await prisma.herbKnowledgeEntry.count({ where: { herbCode: rest.code, isActive: true, ...VERIFIED } });
    return { ...rest, entryCount: _count?.entries ?? 0, citedCount };
}

async function listEntries(code, { category, citedOnly = false, page = 1, pageSize = 50 } = {}) {
    const species = await _getSpeciesOr404(code);

    const safePage = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
    const safeSize = Math.min(MAX_PAGE_SIZE, Math.max(1, Number.isFinite(pageSize) ? Math.floor(pageSize) : 50));
    const where = {
        herbCode: species.code,
        isActive: true,
        ...(category ? { category: normalizeCode(category) } : {}),
        ...(citedOnly ? VERIFIED : {}),
    };

    const [entries, total] = await Promise.all([
        prisma.herbKnowledgeEntry.findMany({
            where,
            select: {
                id: true, herbCode: true, category: true, title: true, content: true,
                valueNumber: true, unit: true, source: true, sortOrder: true,
                verificationStatus: true, isActive: true,
            },
            orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }],
            skip: (safePage - 1) * safeSize,
            take: safeSize,
        }),
        prisma.herbKnowledgeEntry.count({ where }),
    ]);

    return { herbCode: species.code, page: safePage, pageSize: safeSize, total, entries };
}

function _validateEntry(payload) {
    const parsed = entrySchema.safeParse(payload);
    if (!parsed.success) {
        return { ok: false, error: parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') };
    }
    const data = parsed.data;
    return {
        ok: true,
        value: {
            category: data.category,
            title: data.title,
            content: data.content,
            valueNumber: data.valueNumber ?? null,
            unit: data.unit || null,
            source: data.source || null,
            sortOrder: data.sortOrder ?? 0,
        },
    };
}

async function createEntry(code, payload, { actor } = {}) {
    const species = await _getSpeciesOr404(code);
    const check = _validateEntry(payload);
    if (!check.ok) {
        throw httpError(400, 'HERB_ENTRY_INVALID', `Invalid herb entry: ${check.error}`);
    }
    const verification = resolveCreateVerification(payload, check.value.source);
    const entry = await prisma.herbKnowledgeEntry.create({
        data: {
            herbCode: species.code,
            speciesId: species.id,
            verificationStatus: verification.verificationStatus,
            verifiedBy: verification.verifiedBy,
            verifiedAt: verification.verifiedAt,
            ...check.value,
        },
    });
    logger.info(`[Herb] entry created: ${entry.id} (${species.code}/${check.value.category}) by ${actor?.id || '?'}`);
    return entry;
}

async function updateEntry(id, payload) {
    // Partial update: category ผ่าน normalize+enum-check; ที่เหลือ validate ชนิด/
    // ความยาว ด้วย partial schema เดียวกับ create (กัน client-input → 500 และ
    // กัน blank-content bypass min-length).
    const patch = {};
    if (payload.category !== undefined) {
        if (!CATEGORIES.includes(normalizeCode(payload.category))) {
            throw httpError(400, 'HERB_ENTRY_INVALID', 'Invalid category');
        }
        patch.category = normalizeCode(payload.category);
    }
    const parsed = entryPatchSchema.safeParse(payload);
    if (!parsed.success) {
        const detail = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
        throw httpError(400, 'HERB_ENTRY_INVALID', `Invalid herb entry patch: ${detail}`);
    }
    const d = parsed.data;
    for (const key of ['title', 'content', 'unit', 'source']) {
        if (d[key] !== undefined) { patch[key] = d[key]; }
    }
    if (d.valueNumber !== undefined) { patch.valueNumber = d.valueNumber; }
    if (d.sortOrder !== undefined) { patch.sortOrder = d.sortOrder; }
    if (d.isActive !== undefined) { patch.isActive = d.isActive; }

    if (payload.verificationStatus !== undefined) {
        const ssru = assertSsruVerifiedClaim(payload);
        if (ssru) {
            patch.verificationStatus = ssru.verificationStatus;
            patch.verifiedBy = ssru.verifiedBy;
            patch.verifiedAt = ssru.verifiedAt;
        } else {
            patch.verificationStatus = payload.verificationStatus;
            patch.verifiedBy = null;
            patch.verifiedAt = null;
        }
    }

    try {
        return await prisma.herbKnowledgeEntry.update({ where: { id }, data: patch });
    } catch (error) {
        if (error.code === 'P2025') {
            throw httpError(404, 'HERB_ENTRY_NOT_FOUND', 'Herb entry not found');
        }
        throw error;
    }
}

async function deleteEntry(id) {
    try {
        await prisma.herbKnowledgeEntry.delete({ where: { id } });
        return { id };
    } catch (error) {
        if (error.code === 'P2025') {
            throw httpError(404, 'HERB_ENTRY_NOT_FOUND', 'Herb entry not found');
        }
        throw error;
    }
}

/**
 * Best-effort bulk load for SSRU content: validate every row, import the valid
 * ones in one createMany, and report the rejects — a single malformed row must
 * never fail the whole upload.
 */
async function bulkImportEntries(code, rows, { actor } = {}) {
    const species = await _getSpeciesOr404(code);
    const list = Array.isArray(rows) ? rows : [];

    if (list.length > MAX_IMPORT_ROWS) {
        throw httpError(400, 'HERB_IMPORT_TOO_LARGE',
            `Too many rows (${list.length}); import at most ${MAX_IMPORT_ROWS} per request`);
    }

    const valid = [];
    const errors = [];
    list.forEach((row, index) => {
        const check = _validateEntry(row);
        if (!check.ok) {
            errors.push({ row: index + 1, error: check.error });
            return;
        }
        try {
            const verification = resolveCreateVerification(row, check.value.source);
            valid.push({
                herbCode: species.code,
                speciesId: species.id,
                verificationStatus: verification.verificationStatus,
                verifiedBy: verification.verifiedBy,
                verifiedAt: verification.verifiedAt,
                ...check.value,
            });
        } catch (error) {
            if (error.statusCode === 400) {
                errors.push({ row: index + 1, error: error.message });
                return;
            }
            throw error;
        }
    });

    if (valid.length > 0) {
        await prisma.herbKnowledgeEntry.createMany({ data: valid });
    }
    logger.info(`[Herb] bulk import ${species.code}: ${valid.length} imported / ${errors.length} skipped by ${actor?.id || '?'}`);

    return { herbCode: species.code, imported: valid.length, skipped: errors.length, errors };
}

/** KPI A7 coverage: verifiedCount / meets300 count ONLY CITED + SSRU_VERIFIED. */
async function getCoverageStats() {
    const [species, grouped, cited, drafts] = await Promise.all([
        prisma.herbSpecies.findMany({ orderBy: { sortOrder: 'asc' } }),
        prisma.herbKnowledgeEntry.groupBy({ by: ['herbCode'], _count: { _all: true } }),
        citedCountsByHerb(),
        draftCountsByHerb(),
    ]);
    const countByCode = new Map(grouped.map(g => [g.herbCode, g._count?._all ?? 0]));

    const herbs = species.map((s) => {
        const count = countByCode.get(s.code) ?? 0;
        const verifiedCount = cited.get(s.code) ?? 0;
        const draftCount = drafts.get(s.code) ?? 0;
        return {
            code: s.code,
            nameTH: s.nameTH,
            count,
            cited: verifiedCount,
            verifiedCount,
            draftCount,
            meets300: verifiedCount >= KPI_TARGET_PER_HERB,
        };
    });

    return {
        target: KPI_TARGET_PER_HERB,
        totalHerbs: herbs.length,
        herbsMeetingTarget: herbs.filter(h => h.meets300).length,
        totalEntries: herbs.reduce((acc, h) => acc + h.count, 0),
        totalCited: herbs.reduce((acc, h) => acc + h.cited, 0),
        totalVerified: herbs.reduce((acc, h) => acc + h.verifiedCount, 0),
        totalDraft: herbs.reduce((acc, h) => acc + h.draftCount, 0),
        herbs,
    };
}

module.exports = {
    CATEGORIES,
    KPI_TARGET_PER_HERB,
    VERIFIED_STATUSES,
    listSpecies,
    getSpecies,
    listEntries,
    createEntry,
    updateEntry,
    deleteEntry,
    bulkImportEntries,
    getCoverageStats,
};
