'use strict';

/**
 * Phase 2 GACP domain integrity: SSRU_VERIFIED is a verified claim.
 * Callers MUST NOT stamp verificationStatus SSRU_VERIFIED unless both
 * verifiedBy (non-empty string) and verifiedAt (valid date/timestamp)
 * are provided. Missing proof fails closed with 400.
 */

jest.mock('../../shared/logger', () => {
    const l = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { ...l, createLogger: jest.fn(() => l) };
});

const mockSpeciesFindUnique = jest.fn();
const mockEntryCreate = jest.fn();
const mockEntryUpdate = jest.fn();
const mockEntryCreateMany = jest.fn();

jest.mock('../../services/prisma-database', () => ({
    prisma: {
        herbSpecies: {
            findUnique: (...a) => mockSpeciesFindUnique(...a),
        },
        herbKnowledgeEntry: {
            create: (...a) => mockEntryCreate(...a),
            update: (...a) => mockEntryUpdate(...a),
            createMany: (...a) => mockEntryCreateMany(...a),
        },
    },
}));

const herbService = require('../../services/herb-knowledge-service');

const ACTOR = { id: 'admin-uuid' };
const SPECIES = { id: 's1', code: 'CANNABIS' };
const VALID_ENTRY = {
    category: 'CULTIVATION',
    title: 'ระยะปลูก',
    content: 'ระยะปลูกที่แนะนำสำหรับแปลงกลางแจ้ง',
};

beforeEach(() => {
    jest.clearAllMocks();
    mockSpeciesFindUnique.mockResolvedValue(SPECIES);
    mockEntryCreate.mockImplementation(async ({ data }) => ({ id: 'e1', ...data }));
    mockEntryUpdate.mockImplementation(async ({ where, data }) => ({ id: where.id, ...data }));
    mockEntryCreateMany.mockResolvedValue({ count: 1 });
});

describe('SSRU_VERIFIED fail-closed guard', () => {
    test('create rejects SSRU_VERIFIED without verifiedBy/verifiedAt', async () => {
        await expect(herbService.createEntry('CANNABIS', {
            ...VALID_ENTRY,
            verificationStatus: 'SSRU_VERIFIED',
        }, { actor: ACTOR })).rejects.toMatchObject({
            statusCode: 400,
            code: 'HERB_SSRU_VERIFIED_INCOMPLETE',
        });
        expect(mockEntryCreate).not.toHaveBeenCalled();
    });

    test('create rejects SSRU_VERIFIED with verifiedBy but no verifiedAt', async () => {
        await expect(herbService.createEntry('CANNABIS', {
            ...VALID_ENTRY,
            verificationStatus: 'SSRU_VERIFIED',
            verifiedBy: 'ssru-reviewer-1',
        }, { actor: ACTOR })).rejects.toMatchObject({
            statusCode: 400,
            code: 'HERB_SSRU_VERIFIED_INCOMPLETE',
        });
        expect(mockEntryCreate).not.toHaveBeenCalled();
    });

    test('create rejects SSRU_VERIFIED with blank verifiedBy or invalid verifiedAt', async () => {
        await expect(herbService.createEntry('CANNABIS', {
            ...VALID_ENTRY,
            verificationStatus: 'SSRU_VERIFIED',
            verifiedBy: '   ',
            verifiedAt: '2026-06-01T00:00:00.000Z',
        }, { actor: ACTOR })).rejects.toMatchObject({
            statusCode: 400,
            code: 'HERB_SSRU_VERIFIED_INCOMPLETE',
        });

        await expect(herbService.createEntry('CANNABIS', {
            ...VALID_ENTRY,
            verificationStatus: 'SSRU_VERIFIED',
            verifiedBy: 'ssru-reviewer-1',
            verifiedAt: 'not-a-date',
        }, { actor: ACTOR })).rejects.toMatchObject({
            statusCode: 400,
            code: 'HERB_SSRU_VERIFIED_INCOMPLETE',
        });
        expect(mockEntryCreate).not.toHaveBeenCalled();
    });

    test('create accepts SSRU_VERIFIED with valid verifiedBy and verifiedAt', async () => {
        const verifiedAt = '2026-06-01T09:00:00.000Z';
        const entry = await herbService.createEntry('CANNABIS', {
            ...VALID_ENTRY,
            verificationStatus: 'SSRU_VERIFIED',
            verifiedBy: 'ssru-reviewer-1',
            verifiedAt,
        }, { actor: ACTOR });

        expect(entry.verificationStatus).toBe('SSRU_VERIFIED');
        expect(entry.verifiedBy).toBe('ssru-reviewer-1');
        expect(entry.verifiedAt).toEqual(new Date(verifiedAt));
        expect(mockEntryCreate).toHaveBeenCalledTimes(1);
        expect(mockEntryCreate.mock.calls[0][0].data).toMatchObject({
            verificationStatus: 'SSRU_VERIFIED',
            verifiedBy: 'ssru-reviewer-1',
        });
    });

    test('update rejects SSRU_VERIFIED without verifiedBy/verifiedAt', async () => {
        await expect(herbService.updateEntry('e1', {
            verificationStatus: 'SSRU_VERIFIED',
        })).rejects.toMatchObject({
            statusCode: 400,
            code: 'HERB_SSRU_VERIFIED_INCOMPLETE',
        });
        expect(mockEntryUpdate).not.toHaveBeenCalled();
    });

    test('update accepts SSRU_VERIFIED with valid verifiedBy and verifiedAt', async () => {
        const verifiedAt = new Date('2026-06-02T03:00:00.000Z');
        const entry = await herbService.updateEntry('e1', {
            verificationStatus: 'SSRU_VERIFIED',
            verifiedBy: 'ssru-reviewer-2',
            verifiedAt,
        });

        expect(entry.verificationStatus).toBe('SSRU_VERIFIED');
        expect(mockEntryUpdate.mock.calls[0][0].data).toEqual({
            verificationStatus: 'SSRU_VERIFIED',
            verifiedBy: 'ssru-reviewer-2',
            verifiedAt,
        });
    });
});

describe('AI_DRAFT and CITED behavior remains intact', () => {
    test('create without verificationStatus defaults to AI_DRAFT when source has no URL', async () => {
        const entry = await herbService.createEntry('CANNABIS', {
            ...VALID_ENTRY,
            source: 'DTAM 2569',
        }, { actor: ACTOR });

        expect(entry.verificationStatus).toBe('AI_DRAFT');
        expect(mockEntryCreate.mock.calls[0][0].data.verificationStatus).toBe('AI_DRAFT');
    });

    test('create without verificationStatus defaults to CITED when source has a URL', async () => {
        const entry = await herbService.createEntry('CANNABIS', {
            ...VALID_ENTRY,
            source: 'WHO GACP · https://example.test/gacp · เข้าถึง 2026-06-01',
        }, { actor: ACTOR });

        expect(entry.verificationStatus).toBe('CITED');
        expect(mockEntryCreate.mock.calls[0][0].data.verificationStatus).toBe('CITED');
    });

    test('create still accepts explicit AI_DRAFT and CITED without verifiedBy/verifiedAt', async () => {
        const draft = await herbService.createEntry('CANNABIS', {
            ...VALID_ENTRY,
            verificationStatus: 'AI_DRAFT',
        }, { actor: ACTOR });
        expect(draft.verificationStatus).toBe('AI_DRAFT');

        const cited = await herbService.createEntry('CANNABIS', {
            ...VALID_ENTRY,
            title: 'แหล่งอ้างอิง',
            verificationStatus: 'CITED',
            source: 'Thai GACP · https://example.test/thai-gacp · เข้าถึง 2026-06-01',
        }, { actor: ACTOR });
        expect(cited.verificationStatus).toBe('CITED');
        expect(mockEntryCreate).toHaveBeenCalledTimes(2);
    });

    test('update still accepts AI_DRAFT and CITED without verifiedBy/verifiedAt', async () => {
        await herbService.updateEntry('e1', { verificationStatus: 'AI_DRAFT' });
        expect(mockEntryUpdate.mock.calls[0][0].data).toEqual({
            verificationStatus: 'AI_DRAFT',
            verifiedBy: null,
            verifiedAt: null,
        });

        await herbService.updateEntry('e1', { verificationStatus: 'CITED' });
        expect(mockEntryUpdate.mock.calls[1][0].data).toEqual({
            verificationStatus: 'CITED',
            verifiedBy: null,
            verifiedAt: null,
        });
    });

    test('bulk import still loads AI_DRAFT/CITED rows and skips unverified SSRU_VERIFIED', async () => {
        const result = await herbService.bulkImportEntries('CANNABIS', [
            { ...VALID_ENTRY, verificationStatus: 'AI_DRAFT' },
            {
                ...VALID_ENTRY,
                title: 'อ้างอิง',
                verificationStatus: 'CITED',
                source: 'ASEAN GAP · https://example.test/asean · เข้าถึง 2026-06-01',
            },
            { ...VALID_ENTRY, title: 'อ้างว่ายืนยันแล้ว', verificationStatus: 'SSRU_VERIFIED' },
            {
                ...VALID_ENTRY,
                title: 'ยืนยันครบ',
                verificationStatus: 'SSRU_VERIFIED',
                verifiedBy: 'ssru-reviewer-1',
                verifiedAt: '2026-06-01T00:00:00.000Z',
            },
        ], { actor: ACTOR });

        expect(result.imported).toBe(3);
        expect(result.skipped).toBe(1);
        expect(result.errors[0].error).toMatch(/SSRU_VERIFIED/);
        const created = mockEntryCreateMany.mock.calls[0][0].data;
        expect(created.map((row) => row.verificationStatus)).toEqual([
            'AI_DRAFT', 'CITED', 'SSRU_VERIFIED',
        ]);
        expect(created[2].verifiedBy).toBe('ssru-reviewer-1');
    });
});

describe('downgrade from SSRU_VERIFIED clears verification stamps', () => {
    test('downgrade SSRU_VERIFIED to CITED clears verifiedBy and verifiedAt', async () => {
        const entry = await herbService.updateEntry('e1', { verificationStatus: 'CITED' });

        expect(entry.verificationStatus).toBe('CITED');
        expect(entry.verifiedBy).toBeNull();
        expect(entry.verifiedAt).toBeNull();
        expect(mockEntryUpdate.mock.calls[0][0].data).toEqual({
            verificationStatus: 'CITED',
            verifiedBy: null,
            verifiedAt: null,
        });
    });

    test('downgrade SSRU_VERIFIED to AI_DRAFT clears verifiedBy and verifiedAt', async () => {
        const entry = await herbService.updateEntry('e1', { verificationStatus: 'AI_DRAFT' });

        expect(entry.verificationStatus).toBe('AI_DRAFT');
        expect(entry.verifiedBy).toBeNull();
        expect(entry.verifiedAt).toBeNull();
        expect(mockEntryUpdate.mock.calls[0][0].data).toEqual({
            verificationStatus: 'AI_DRAFT',
            verifiedBy: null,
            verifiedAt: null,
        });
    });

    test('downgrade SSRU_VERIFIED to REJECTED clears verifiedBy and verifiedAt', async () => {
        const entry = await herbService.updateEntry('e1', { verificationStatus: 'REJECTED' });

        expect(entry.verificationStatus).toBe('REJECTED');
        expect(entry.verifiedBy).toBeNull();
        expect(entry.verifiedAt).toBeNull();
        expect(mockEntryUpdate.mock.calls[0][0].data).toEqual({
            verificationStatus: 'REJECTED',
            verifiedBy: null,
            verifiedAt: null,
        });
    });

    test('caller-supplied verifiedBy is nulled when status is not SSRU_VERIFIED', async () => {
        const entry = await herbService.updateEntry('e1', {
            verificationStatus: 'CITED',
            verifiedBy: 'should-not-stick',
            verifiedAt: '2026-06-01T00:00:00.000Z',
        });

        expect(entry.verifiedBy).toBeNull();
        expect(entry.verifiedAt).toBeNull();
        expect(mockEntryUpdate.mock.calls[0][0].data).toEqual({
            verificationStatus: 'CITED',
            verifiedBy: null,
            verifiedAt: null,
        });
    });

    test('update without verificationStatus leaves verification stamps untouched', async () => {
        await herbService.updateEntry('e1', { title: 'ชื่อใหม่' });

        const data = mockEntryUpdate.mock.calls[0][0].data;
        expect(data).toEqual({ title: 'ชื่อใหม่' });
        expect(data).not.toHaveProperty('verifiedBy');
        expect(data).not.toHaveProperty('verifiedAt');
        expect(data).not.toHaveProperty('verificationStatus');
    });
});
