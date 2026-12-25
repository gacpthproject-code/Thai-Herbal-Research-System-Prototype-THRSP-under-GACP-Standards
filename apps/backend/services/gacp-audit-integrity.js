'use strict';

/**
 * Phase 1B GACP data-integrity helpers.
 *
 *   - detectBackdatedAuditEntry: flags an AuditLog whose eventOccurredAt is
 *     after recordedAt, or whose lag exceeds BACKDATE_LAG_MS.
 *   - assertCoaValid: BatchLabResult COA must carry a SHA-256 fileHash and
 *     remain valid for at most one year from reportedAt.
 *   - assertNonConformitiesAllowIssuance: open CRITICAL NC blocks certificate
 *     mint; open MAJOR NC requires CAR closure (the FAIL must be re-answered).
 */

const BACKDATE_LAG_MS = 5 * 60 * 1000;
const COA_MAX_AGE_MS = 365 * 24 * 60 * 60 * 1000;
const SHA256_HEX = /^[a-f0-9]{64}$/i;

function refuse(code, message, statusCode = 409) {
    const err = new Error(message);
    err.code = code;
    err.statusCode = statusCode;
    return err;
}

/**
 * @param {{ eventOccurredAt?: Date|string|null, recordedAt?: Date|string|null, thresholdMs?: number }} args
 * @returns {{ isBackdated: boolean, reason: string|null, lagMs: number|null }}
 */
function detectBackdatedAuditEntry({
    eventOccurredAt,
    recordedAt,
    thresholdMs = BACKDATE_LAG_MS,
} = {}) {
    if (eventOccurredAt == null || recordedAt == null) {
        return { isBackdated: false, reason: null, lagMs: null };
    }
    const eventMs = new Date(eventOccurredAt).getTime();
    const recordedMs = new Date(recordedAt).getTime();
    if (Number.isNaN(eventMs) || Number.isNaN(recordedMs)) {
        return { isBackdated: false, reason: null, lagMs: null };
    }
    const lagMs = recordedMs - eventMs;
    if (eventMs > recordedMs) {
        return { isBackdated: true, reason: 'EVENT_AFTER_RECORDED', lagMs };
    }
    if (lagMs > thresholdMs) {
        return { isBackdated: true, reason: 'LAG_EXCEEDS_THRESHOLD', lagMs };
    }
    return { isBackdated: false, reason: null, lagMs };
}

function stampAuditTimestamps(event = {}, now = new Date()) {
    const recordedAt = event.recordedAt ? new Date(event.recordedAt) : now;
    const eventOccurredAt = event.eventOccurredAt
        ? new Date(event.eventOccurredAt)
        : (event.timestamp ? new Date(event.timestamp) : recordedAt);
    const detected = detectBackdatedAuditEntry({ eventOccurredAt, recordedAt });
    return {
        eventOccurredAt,
        recordedAt,
        isBackdated: Boolean(event.isBackdated) || detected.isBackdated,
        detection: detected,
    };
}

/**
 * COA validity: SHA-256 fileHash required; reportedAt required; expiry is
 * coaExpiresAt when present, otherwise reportedAt + 1 year. Expired COA is refused.
 *
 * @param {{ fileHash?: string|null, reportedAt?: Date|string|null, coaExpiresAt?: Date|string|null }} row
 * @param {Date} [now]
 */
function assertCoaValid(row, now = new Date()) {
    if (!row || typeof row !== 'object') {
        throw refuse('COA_REQUIRED', 'COA row is required', 400);
    }
    const hash = String(row.fileHash || '').trim();
    if (!SHA256_HEX.test(hash)) {
        throw refuse('COA_FILE_HASH_REQUIRED', 'COA fileHash must be a SHA-256 hex digest', 400);
    }
    if (row.reportedAt == null || row.reportedAt === '') {
        throw refuse('COA_REPORTED_AT_REQUIRED', 'COA reportedAt is required', 400);
    }
    const reportedAt = new Date(row.reportedAt);
    if (Number.isNaN(reportedAt.getTime())) {
        throw refuse('COA_REPORTED_AT_INVALID', 'COA reportedAt is not a valid date', 400);
    }
    const expiresAt = row.coaExpiresAt
        ? new Date(row.coaExpiresAt)
        : new Date(reportedAt.getTime() + COA_MAX_AGE_MS);
    if (Number.isNaN(expiresAt.getTime())) {
        throw refuse('COA_EXPIRES_AT_INVALID', 'COA coaExpiresAt is not a valid date', 400);
    }
    const maxExpiry = new Date(reportedAt.getTime() + COA_MAX_AGE_MS);
    if (expiresAt.getTime() > maxExpiry.getTime()) {
        throw refuse('COA_VALIDITY_EXCEEDS_ONE_YEAR', 'COA validity cannot exceed 1 year from reportedAt', 400);
    }
    if (now.getTime() > expiresAt.getTime()) {
        throw refuse('COA_EXPIRED', 'COA is expired (validity ≤ 1 year from reportedAt)', 409);
    }
    if (now.getTime() - reportedAt.getTime() > COA_MAX_AGE_MS) {
        throw refuse('COA_EXPIRED', 'COA is older than 1 year from reportedAt', 409);
    }
    return { fileHash: hash.toLowerCase(), reportedAt, coaExpiresAt: expiresAt };
}

function defaultNcSeverity({ response, isCritical, ncSeverity }) {
    if (ncSeverity) { return ncSeverity; }
    if (response !== 'FAIL') { return null; }
    return isCritical ? 'CRITICAL' : 'MAJOR';
}

/**
 * Open FAIL items: CRITICAL blocks issuance; MAJOR blocks until CAR closure
 * (item re-answered PASS/NA). MINOR does not block mint.
 *
 * @param {Array<{ response: string, ncSeverity?: string|null, isCritical?: boolean }>} items
 */
function assertNonConformitiesAllowIssuance(items = []) {
    const open = (items || []).filter((item) => item && item.response === 'FAIL');
    const critical = open.filter((item) => (item.ncSeverity || (item.isCritical ? 'CRITICAL' : 'MAJOR')) === 'CRITICAL');
    if (critical.length > 0) {
        throw refuse(
            'CRITICAL_NC_BLOCKS_ISSUANCE',
            `Certificate issuance blocked: ${critical.length} open CRITICAL non-conformit${critical.length === 1 ? 'y' : 'ies'}`,
            409,
        );
    }
    const major = open.filter((item) => (item.ncSeverity || (item.isCritical ? 'CRITICAL' : 'MAJOR')) === 'MAJOR');
    if (major.length > 0) {
        throw refuse(
            'MAJOR_NC_REQUIRES_CAR_CLOSURE',
            `Certificate issuance blocked: ${major.length} open MAJOR non-conformit${major.length === 1 ? 'y' : 'ies'} require CAR closure`,
            409,
        );
    }
    return { openCritical: 0, openMajor: 0, openMinor: open.length };
}

async function loadChecklistItemsForApplication(prisma, applicationId, auditId = null) {
    if (!prisma?.farmAuditChecklistItem?.findMany) { return []; }
    const where = auditId
        ? { auditId }
        : { audit: { applicationId } };
    return prisma.farmAuditChecklistItem.findMany({
        where,
        select: { response: true, ncSeverity: true, isCritical: true, itemCode: true, auditId: true },
    });
}

async function assertApplicationNonConformitiesAllowIssuance({ prisma, applicationId, auditId = null }) {
    const items = await loadChecklistItemsForApplication(prisma, applicationId, auditId);
    return assertNonConformitiesAllowIssuance(items);
}

module.exports = {
    BACKDATE_LAG_MS,
    COA_MAX_AGE_MS,
    detectBackdatedAuditEntry,
    stampAuditTimestamps,
    assertCoaValid,
    defaultNcSeverity,
    assertNonConformitiesAllowIssuance,
    assertApplicationNonConformitiesAllowIssuance,
    loadChecklistItemsForApplication,
};
