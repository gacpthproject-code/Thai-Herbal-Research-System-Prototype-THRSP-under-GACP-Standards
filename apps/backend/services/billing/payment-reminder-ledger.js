'use strict';

/**
 * Payment-reminder dedup ledger after PaymentReminderLog was removed (Phase 1B).
 * Each delivered reminder is an append-only AuditLog row:
 *   action = PAYMENT_REMINDER_SENT
 *   resourceType = APPLICATION
 *   metadata.milestone / reminderType / intendedDate
 */

const ACTION = 'PAYMENT_REMINDER_SENT';

function reminderWhere(applicationId, milestone, reminderType = null) {
    const where = {
        action: ACTION,
        resourceType: 'APPLICATION',
        resourceId: applicationId,
        metadata: { path: ['milestone'], equals: milestone },
    };
    return { where, reminderType };
}

async function listDeliveredReminders(prisma, applicationId, milestone) {
    if (!prisma?.auditLog?.findMany) { return []; }
    const rows = await prisma.auditLog.findMany({
        where: {
            action: ACTION,
            resourceType: 'APPLICATION',
            resourceId: applicationId,
        },
        select: { metadata: true, recordedAt: true, createdAt: true },
    });
    return rows.filter((row) => {
        const meta = row.metadata && typeof row.metadata === 'object' ? row.metadata : {};
        return meta.milestone === milestone;
    });
}

async function sentReminderTypes(prisma, applicationId, milestone) {
    const rows = await listDeliveredReminders(prisma, applicationId, milestone);
    return new Set(rows.map((row) => row.metadata?.reminderType).filter(Boolean));
}

async function recordDeliveredReminder(prisma, {
    applicationId,
    organizationId,
    milestone,
    reminderType,
    intendedDate,
    actorId = 'SYSTEM',
}) {
    const { auditLogger, AuditCategory, AuditSeverity, ResourceType } = require('../../middleware/audit-logger');
    return auditLogger.log({
        category: AuditCategory.PAYMENT,
        action: ACTION,
        severity: AuditSeverity.INFO,
        actorId,
        actorRole: 'SYSTEM',
        resourceType: ResourceType.APPLICATION,
        resourceId: applicationId,
        organizationId,
        metadata: {
            milestone,
            reminderType,
            intendedDate: intendedDate ? new Date(intendedDate).toISOString() : null,
        },
    });
}

module.exports = {
    ACTION,
    reminderWhere,
    listDeliveredReminders,
    sentReminderTypes,
    recordDeliveredReminder,
};
