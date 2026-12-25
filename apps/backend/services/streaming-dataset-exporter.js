'use strict';

/**
 * Cursor-paginated Readable exporter for CSV / NDJSON.
 * Each page is fetched, mapped, and pushed; the full table never sits in RAM.
 */

const { Readable } = require('stream');
const { prisma } = require('./prisma-database');
const { neutralizeCsvFormula } = require('../shared/csv-utils');

const PAGE_SIZE = 1000;
const ORDER = Object.freeze([{ createdAt: 'asc' }, { id: 'asc' }]);
const VERIFIED_HERB_STATUSES = Object.freeze(['CITED', 'SSRU_VERIFIED']);

const HERB_KNOWLEDGE_FIELDS = Object.freeze([
    'id', 'herbCode', 'category', 'title', 'content', 'valueNumber', 'unit',
    'source', 'verificationStatus', 'createdAt',
]);

const prismaName = (model) => model.charAt(0).toLowerCase() + model.slice(1);

function csvCell(value) {
    return `"${neutralizeCsvFormula(String(value ?? '')).replace(/"/g, '""')}"`;
}

function csvHeader(fields) {
    return `\uFEFF${fields.map((field) => csvCell(field)).join(',')}\n`;
}

function csvRow(fields, row) {
    return `${fields.map((field) => csvCell(row[field])).join(',')}\n`;
}

function ndjsonRow(row) {
    return `${JSON.stringify(row)}\n`;
}

async function fetchCursorPage(model, { where, select, cursor, pageSize }) {
    return prisma[prismaName(model)].findMany({
        where,
        select,
        orderBy: [...ORDER],
        take: pageSize,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
}

/**
 * @param {object} options
 * @param {string} options.model Prisma model name, e.g. 'HerbKnowledgeEntry'
 * @param {object} options.where
 * @param {object} options.select
 * @param {string[]} options.fields output column order
 * @param {'csv'|'jsonl'|'ndjson'} options.format
 * @param {(record: object) => object} [options.mapRow]
 * @param {number} [options.pageSize]
 * @returns {Readable}
 */
function createStreamingExporter({
    model,
    where = {},
    select,
    fields,
    format = 'csv',
    mapRow = (record) => record,
    pageSize = PAGE_SIZE,
} = {}) {
    const normalizedFormat = format === 'ndjson' ? 'jsonl' : format;
    if (normalizedFormat !== 'csv' && normalizedFormat !== 'jsonl') {
        throw Object.assign(new Error('format must be csv or jsonl'), { statusCode: 400, code: 'INVALID_FORMAT' });
    }

    let cursor = null;
    let headerSent = false;
    let exhausted = false;
    let fetching = false;
    let rows = 0;

    const stream = new Readable({
        read() {
            if (exhausted) {
                this.push(null);
                return;
            }
            if (fetching) {
                return;
            }
            fetching = true;
            fetchCursorPage(model, { where, select, cursor, pageSize })
                .then((page) => {
                    if (normalizedFormat === 'csv' && !headerSent) {
                        this.push(csvHeader(fields));
                        headerSent = true;
                    }
                    for (const record of page) {
                        const row = mapRow(record);
                        this.push(normalizedFormat === 'csv' ? csvRow(fields, row) : ndjsonRow(row));
                        rows += 1;
                    }
                    if (page.length < pageSize) {
                        exhausted = true;
                        this.push(null);
                    } else {
                        cursor = page[page.length - 1].id;
                    }
                })
                .catch((error) => {
                    this.destroy(error);
                })
                .finally(() => {
                    fetching = false;
                });
        },
    });

    stream.rowCount = () => rows;
    return stream;
}

function herbKnowledgeSelect() {
    return {
        id: true,
        createdAt: true,
        herbCode: true,
        category: true,
        title: true,
        content: true,
        valueNumber: true,
        unit: true,
        source: true,
        verificationStatus: true,
    };
}

function herbKnowledgeWhere({ herbCode } = {}) {
    return {
        isActive: true,
        verificationStatus: { in: [...VERIFIED_HERB_STATUSES] },
        ...(herbCode ? { herbCode: String(herbCode).trim().toUpperCase() } : {}),
    };
}

function createHerbKnowledgeExportStream({ format = 'csv', herbCode = null, pageSize = PAGE_SIZE } = {}) {
    return createStreamingExporter({
        model: 'HerbKnowledgeEntry',
        where: herbKnowledgeWhere({ herbCode }),
        select: herbKnowledgeSelect(),
        fields: [...HERB_KNOWLEDGE_FIELDS],
        format,
        pageSize,
        mapRow: (record) => ({
            id: record.id,
            herbCode: record.herbCode,
            category: record.category,
            title: record.title,
            content: record.content,
            valueNumber: record.valueNumber,
            unit: record.unit,
            source: record.source,
            verificationStatus: record.verificationStatus,
            createdAt: record.createdAt instanceof Date ? record.createdAt.toISOString() : record.createdAt,
        }),
    });
}

async function collectStream(stream) {
    const chunks = [];
    for await (const chunk of stream) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
    }
    return Buffer.concat(chunks);
}

module.exports = {
    PAGE_SIZE,
    VERIFIED_HERB_STATUSES,
    HERB_KNOWLEDGE_FIELDS,
    createStreamingExporter,
    createHerbKnowledgeExportStream,
    herbKnowledgeWhere,
    collectStream,
    csvHeader,
    csvRow,
    ndjsonRow,
};
