'use strict';

/**
 * Phase 1C — checkout settlement + Stripe webhook idempotency contract.
 *
 * Locks the live money path that PR 1B must keep intact while JournalEntry /
 * JournalLine / CheckoutDocument are decoupled:
 *   - Invoice → paid, receipt columns bound to the settlement number
 *   - PaymentTransaction → SUCCESS
 *   - Application status unlock M1 → DOC_FEE_PAID, M2 → AUDIT_FEE_PAID
 *   - Quotation close after the settle commit
 *   - Duplicate Stripe webhook (at-least-once) is a 200 no-op
 *
 * Assertions deliberately do NOT pin JournalEntry / JournalLine /
 * CheckoutDocument writes. Prisma, the payment adapter, and quotation close
 * are mocked so the suite runs offline.
 */

process.env.STRIPE_SECRET_KEY = `sk_test_${'x'.repeat(24)}`;
process.env.STRIPE_WEBHOOK_SECRET = `whsec_${'x'.repeat(24)}`;

jest.mock('../../shared/logger', () => {
    const l = { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() };
    return { ...l, createLogger: jest.fn(() => l) };
});

const mockRecordPhaseInvoiced = jest.fn(async () => ({
    quotationId: 'qt-1', phase: 'PHASE_1', closed: true, status: 'ACCEPTED', stamped: true,
}));
jest.mock('../../services/quotation-service', () => ({
    recordPhaseInvoiced: (...args) => mockRecordPhaseInvoiced(...args),
}));

jest.mock('../../middleware/audit-logger', () => ({
    auditLogger: { log: jest.fn(async () => ({})) },
    AuditCategory: { PAYMENT: 'PAYMENT' },
    AuditSeverity: { INFO: 'INFO', WARNING: 'WARNING', ERROR: 'ERROR', CRITICAL: 'CRITICAL' },
    ResourceType: { APPLICATION: 'APPLICATION', PAYMENT: 'PAYMENT' },
}));

jest.mock('../../services/notification/domain-helpers', () => ({
    notifyPaymentSuccess: jest.fn(async () => ({})),
    notifyAdminSettlementStatusRefused: jest.fn(async () => ({})),
}));

jest.mock('../../services/tenant-context', () => ({
    withoutTenantScope: (fn) => fn(),
}));

jest.mock('../../services/journal-entry-service', () => ({
    recordPaymentEntry: jest.fn(async () => ({ id: 'je-ignored' })),
}));

const mockWriteApplicationStatus = jest.fn(async () => ({ id: 'app_1' }));
const mockUnpaidMilestonesBefore = jest.fn(async () => []);
jest.mock('../../services/application-status-writer', () => ({
    writeApplicationStatus: (...args) => mockWriteApplicationStatus(...args),
    unpaidMilestonesBefore: (...args) => mockUnpaidMilestonesBefore(...args),
}));

const RECEIPT_NUMBER = 'TAX-PRD-2026-000042';
jest.mock('../../services/receipt-numbering-service', () => ({
    allocateReceiptNumber: jest.fn(async () => ({ number: RECEIPT_NUMBER })),
    ISSUER: { PLATFORM: 'PLATFORM', DTAM: 'DTAM' },
}));

const mockVerifyWebhookSignature = jest.fn();
jest.mock('../../services/payment/payment-adapter', () => ({
    getPaymentAdapter: () => ({ verifyWebhookSignature: mockVerifyWebhookSignature }),
}));

const { FEE_DEFAULTS } = require('../../config/business-rules');
const { toSatang } = require('../../config/stripe');
const { SETTLED_TARGET_STATE } = require('../../shared/checkout-status');

function phaseTotals(serviceFee) {
    const vat = Math.round(serviceFee * FEE_DEFAULTS.VAT_RATE);
    return { serviceFee, vat, total: serviceFee + vat };
}

const M1 = phaseTotals(FEE_DEFAULTS.PHASE1_PER_SCOPE);
const M2 = phaseTotals(FEE_DEFAULTS.PHASE2_PER_SCOPE);

let applicationStatus = 'PENDING_DOC_FEE';
let orderLockStatus = 'PENDING_PAYMENT';

const tx = {
    $queryRaw: jest.fn(async (sql) => {
        const text = Array.isArray(sql) ? sql.join('') : String(sql);
        if (text.includes('FROM applications')) {
            return [{ status: applicationStatus }];
        }
        if (text.includes('FROM "invoices"') || text.includes('FROM invoices')) {
            return [{ id: 'inv_1' }];
        }
        return [{ id: 'ord_1', status: orderLockStatus }];
    }),
    $executeRaw: jest.fn(async () => 0),
    checkoutOrder: { update: jest.fn(async () => ({})) },
    invoice: {
        update: jest.fn(async () => ({})),
        findUnique: jest.fn(async () => ({ metadata: { checkoutOrderId: 'ord_1' } })),
    },
    paymentTransaction: { update: jest.fn(async () => ({})) },
    checkoutDocument: { create: jest.fn(async () => ({ id: 'doc-ignored' })) },
    notification: { count: jest.fn(async () => 0) },
};

const mockDb = {
    checkoutOrder: { findFirst: jest.fn() },
    stripeWebhookEvent: {
        create: jest.fn(),
        findUnique: jest.fn(),
        update: jest.fn(async () => ({})),
    },
    $transaction: jest.fn(async (cb) => cb(tx)),
};

jest.mock('../../services/prisma-database', () => ({ prisma: mockDb }));

const settlement = require('../../services/checkout/checkout-settlement-service');
const request = require('supertest');
const express = require('express');

function pendingOrder(overrides = {}) {
    const milestone = overrides.milestone || 'M1';
    const amounts = milestone === 'M2' ? M2 : M1;
    return {
        id: 'ord_1',
        status: 'PENDING_PAYMENT',
        milestone,
        totalPayableAmount: amounts.total,
        platformFeeNet: amounts.serviceFee,
        platformFeeVat: amounts.vat,
        platformFeeGross: amounts.total,
        invoiceId: 'inv_1',
        paymentTransactionId: 'pt_1',
        applicationId: 'app_1',
        organizationId: 'org_1',
        quotationId: 'qt-1',
        stripePaymentIntentId: 'pi_1',
        invoice: { id: 'inv_1', invoiceNumber: 'INV-CO-1', metadata: { checkoutOrderId: 'ord_1' } },
        application: {
            id: 'app_1',
            applicationNumber: 'APP-001',
            status: milestone === 'M2' ? 'PENDING_AUDIT_FEE' : 'PENDING_DOC_FEE',
        },
        ...overrides,
    };
}

function paymentIntent(order, overrides = {}) {
    return {
        id: 'pi_1',
        amount_received: toSatang(order.totalPayableAmount),
        metadata: { checkoutOrderId: order.id },
        livemode: false,
        ...overrides,
    };
}

function webhookApp({ rawBody = true } = {}) {
    const app = express();
    app.use((req, _res, next) => {
        if (rawBody) {
            req.rawBody = Buffer.from('{}');
        }
        next();
    });
    app.use('/webhooks', require('../../routes/api/webhooks/stripe'));
    return app;
}

const drain = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
    jest.clearAllMocks();
    applicationStatus = 'PENDING_DOC_FEE';
    orderLockStatus = 'PENDING_PAYMENT';
    mockUnpaidMilestonesBefore.mockResolvedValue([]);
    mockDb.$transaction.mockImplementation(async (cb) => cb(tx));
    tx.invoice.findUnique.mockResolvedValue({ metadata: { checkoutOrderId: 'ord_1' } });
    tx.notification.count.mockResolvedValue(0);
    mockRecordPhaseInvoiced.mockResolvedValue({
        quotationId: 'qt-1', phase: 'PHASE_1', closed: true, status: 'ACCEPTED', stamped: true,
    });
});

describe('settleFromPaymentIntent — live payment contract', () => {
    test('M1 settle marks invoice paid, charge SUCCESS, unlocks DOC_FEE_PAID, closes quotation', async () => {
        const order = pendingOrder();
        mockDb.checkoutOrder.findFirst.mockResolvedValue(order);

        const result = await settlement.settleFromPaymentIntent({
            paymentIntent: paymentIntent(order),
            eventId: 'evt_m1',
        });

        expect(result).toEqual({ settled: true });
        expect(tx.checkoutOrder.update).toHaveBeenCalledWith({
            where: { id: 'ord_1' },
            data: expect.objectContaining({ status: 'SETTLED', settledAt: expect.any(Date) }),
        });
        expect(tx.invoice.update).toHaveBeenCalledWith({
            where: { id: 'inv_1' },
            data: expect.objectContaining({
                status: 'paid',
                paymentMethod: 'STRIPE',
                receiptNumber: RECEIPT_NUMBER,
                receiptStatus: 'ISSUED',
                receiptIssuedBy: 'stripe-webhook',
                paidAt: expect.any(Date),
                receiptIssuedAt: expect.any(Date),
            }),
        });
        expect(tx.paymentTransaction.update).toHaveBeenCalledWith({
            where: { id: 'pt_1' },
            data: expect.objectContaining({
                status: 'SUCCESS',
                gatewayRef: 'pi_1',
                paidAt: expect.any(Date),
                webhookReceivedAt: expect.any(Date),
            }),
        });
        expect(mockWriteApplicationStatus).toHaveBeenCalledWith(expect.objectContaining({
            applicationId: 'app_1',
            fromStatus: 'PENDING_DOC_FEE',
            toStatus: SETTLED_TARGET_STATE.M1,
            actorId: 'stripe-webhook',
            actorRole: 'SYSTEM',
        }));
        expect(SETTLED_TARGET_STATE.M1).toBe('DOC_FEE_PAID');
        expect(mockRecordPhaseInvoiced).toHaveBeenCalledWith(expect.objectContaining({
            quotationId: 'qt-1',
            applicationId: 'app_1',
            milestone: 'M1',
            invoiceNumber: RECEIPT_NUMBER,
        }));
        expect(mockRecordPhaseInvoiced.mock.calls[0][0].tx).toBeUndefined();
    });

    test('M2 settle unlocks AUDIT_FEE_PAID from PENDING_AUDIT_FEE', async () => {
        applicationStatus = 'PENDING_AUDIT_FEE';
        const order = pendingOrder({ milestone: 'M2' });
        mockDb.checkoutOrder.findFirst.mockResolvedValue(order);

        const result = await settlement.settleFromPaymentIntent({
            paymentIntent: paymentIntent(order, { id: 'pi_2' }),
            eventId: 'evt_m2',
        });

        expect(result).toEqual({ settled: true });
        expect(mockWriteApplicationStatus).toHaveBeenCalledWith(expect.objectContaining({
            fromStatus: 'PENDING_AUDIT_FEE',
            toStatus: SETTLED_TARGET_STATE.M2,
            actorRole: 'SYSTEM',
        }));
        expect(SETTLED_TARGET_STATE.M2).toBe('AUDIT_FEE_PAID');
        expect(mockRecordPhaseInvoiced).toHaveBeenCalledWith(expect.objectContaining({
            milestone: 'M2',
            invoiceNumber: RECEIPT_NUMBER,
        }));
    });

    test('already-SETTLED order is an idempotent no-op: no second invoice or status write', async () => {
        mockDb.checkoutOrder.findFirst.mockResolvedValue(pendingOrder({
            status: 'SETTLED',
            settledAt: new Date('2026-08-28T10:00:00.000Z'),
            invoice: { id: 'inv_1', receiptNumber: RECEIPT_NUMBER, metadata: { livemode: false } },
            application: { id: 'app_1', status: 'DOC_FEE_PAID' },
        }));

        const result = await settlement.settleFromPaymentIntent({
            paymentIntent: paymentIntent(pendingOrder()),
            eventId: 'evt_dup',
        });

        expect(result).toEqual({ settled: true, alreadySettled: true });
        // The already-SETTLED fast path does not re-enter the settle transaction.
        // notifyPaymentSettledOnce may still open a notice transaction; that is
        // not a second settlement.
        expect(tx.checkoutOrder.update).not.toHaveBeenCalled();
        expect(tx.invoice.update).not.toHaveBeenCalled();
        expect(tx.paymentTransaction.update).not.toHaveBeenCalled();
        expect(mockWriteApplicationStatus).not.toHaveBeenCalled();
        expect(mockRecordPhaseInvoiced).toHaveBeenCalledWith(expect.objectContaining({
            invoiceNumber: RECEIPT_NUMBER,
            milestone: 'M1',
        }));
    });

    test('amount mismatch alerts and does not settle invoice, charge, or application', async () => {
        const order = pendingOrder();
        mockDb.checkoutOrder.findFirst.mockResolvedValue(order);

        const result = await settlement.settleFromPaymentIntent({
            paymentIntent: paymentIntent(order, { amount_received: 1 }),
            eventId: 'evt_mismatch',
        });

        expect(result).toEqual({ settled: false, reason: 'AMOUNT_MISMATCH' });
        expect(mockDb.$transaction).not.toHaveBeenCalled();
        expect(tx.invoice.update).not.toHaveBeenCalled();
        expect(mockWriteApplicationStatus).not.toHaveBeenCalled();
        expect(mockRecordPhaseInvoiced).not.toHaveBeenCalled();
    });

    test('unknown PaymentIntent does not settle', async () => {
        mockDb.checkoutOrder.findFirst.mockResolvedValue(null);
        const result = await settlement.settleFromPaymentIntent({
            paymentIntent: { id: 'pi_missing', amount_received: toSatang(M1.total), metadata: {} },
            eventId: 'evt_missing',
        });
        expect(result).toEqual({ settled: false, reason: 'ORDER_NOT_FOUND' });
        expect(tx.invoice.update).not.toHaveBeenCalled();
    });
});

describe('settleEvent bookkeeping', () => {
    test('PROCESSED event is not re-settled', async () => {
        mockDb.stripeWebhookEvent.findUnique.mockResolvedValue({
            id: 'evt_done', status: 'PROCESSED', attempts: 1, payload: {},
        });
        const result = await settlement.settleEvent('evt_done');
        expect(result).toEqual({ status: 'PROCESSED', reason: 'ALREADY' });
        expect(mockDb.checkoutOrder.findFirst).not.toHaveBeenCalled();
    });
});

describe('POST /webhooks/stripe — HTTP idempotency contract', () => {
    const succeededEvent = {
        id: 'evt_http_1',
        type: 'payment_intent.succeeded',
        data: { object: null },
    };

    beforeEach(() => {
        const order = pendingOrder();
        succeededEvent.data.object = paymentIntent(order);
        mockVerifyWebhookSignature.mockReturnValue(succeededEvent);
        mockDb.checkoutOrder.findFirst.mockResolvedValue(order);
        mockDb.stripeWebhookEvent.findUnique.mockResolvedValue({
            id: succeededEvent.id,
            status: 'RECEIVED',
            attempts: 0,
            payload: succeededEvent,
        });
    });

    test('invalid signature is 400 with no event insert', async () => {
        mockVerifyWebhookSignature.mockImplementation(() => {
            throw new Error('bad signature');
        });
        const res = await request(webhookApp())
            .post('/webhooks/stripe')
            .set('stripe-signature', 't')
            .send({});
        expect(res.status).toBe(400);
        expect(res.body).toEqual({ success: false, error: 'INVALID_SIGNATURE' });
        expect(mockDb.stripeWebhookEvent.create).not.toHaveBeenCalled();
    });

    test('missing raw body is 400 fail-closed', async () => {
        const res = await request(webhookApp({ rawBody: false }))
            .post('/webhooks/stripe')
            .set('stripe-signature', 't')
            .send({});
        expect(res.status).toBe(400);
        expect(res.body.error).toBe('INVALID_SIGNATURE');
        expect(mockDb.stripeWebhookEvent.create).not.toHaveBeenCalled();
    });

    test('fresh payment_intent.succeeded ACKs 200 then settles invoice + application', async () => {
        mockDb.stripeWebhookEvent.create.mockResolvedValue({});

        const res = await request(webhookApp())
            .post('/webhooks/stripe')
            .set('stripe-signature', 't')
            .send({});
        await drain();
        await drain();

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, received: true });
        expect(mockDb.stripeWebhookEvent.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ id: 'evt_http_1', status: 'RECEIVED' }),
        }));
        expect(tx.invoice.update).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ status: 'paid', receiptNumber: RECEIPT_NUMBER }),
        }));
        expect(tx.paymentTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({ status: 'SUCCESS' }),
        }));
        expect(mockWriteApplicationStatus).toHaveBeenCalledWith(expect.objectContaining({
            toStatus: 'DOC_FEE_PAID',
            actorRole: 'SYSTEM',
        }));
        expect(mockRecordPhaseInvoiced).toHaveBeenCalled();
        expect(mockDb.stripeWebhookEvent.update).toHaveBeenCalledWith(expect.objectContaining({
            where: { id: 'evt_http_1' },
            data: expect.objectContaining({ status: 'PROCESSED' }),
        }));
    });

    test('redelivered PROCESSED event id is a 200 no-op', async () => {
        mockDb.stripeWebhookEvent.create.mockRejectedValue({ code: 'P2002' });
        mockDb.stripeWebhookEvent.findUnique.mockResolvedValue({
            id: 'evt_http_1', status: 'PROCESSED',
        });

        const res = await request(webhookApp())
            .post('/webhooks/stripe')
            .set('stripe-signature', 't')
            .send({});
        await drain();

        expect(res.status).toBe(200);
        expect(res.body).toEqual({ success: true, duplicate: true });
        expect(mockDb.checkoutOrder.findFirst).not.toHaveBeenCalled();
        expect(tx.invoice.update).not.toHaveBeenCalled();
        expect(mockWriteApplicationStatus).not.toHaveBeenCalled();
    });

    test('redelivered FAILED event re-drives settlement without a second duplicate ACK shape', async () => {
        mockDb.stripeWebhookEvent.create.mockRejectedValue({ code: 'P2002' });
        mockDb.stripeWebhookEvent.findUnique.mockResolvedValue({
            id: 'evt_http_1',
            status: 'FAILED',
            attempts: 1,
            payload: succeededEvent,
        });

        const res = await request(webhookApp())
            .post('/webhooks/stripe')
            .set('stripe-signature', 't')
            .send({});
        await drain();
        await drain();

        expect(res.status).toBe(200);
        expect(res.body.duplicate).toBeUndefined();
        expect(res.body).toEqual({ success: true, received: true });
        expect(tx.invoice.update).toHaveBeenCalled();
        expect(mockWriteApplicationStatus).toHaveBeenCalled();
    });

    test('event-store insert failure returns 500 so Stripe redelivers', async () => {
        mockDb.stripeWebhookEvent.create.mockRejectedValue(new Error('db down'));
        const res = await request(webhookApp())
            .post('/webhooks/stripe')
            .set('stripe-signature', 't')
            .send({});
        expect(res.status).toBe(500);
        expect(res.body).toEqual({ success: false, error: 'EVENT_STORE_UNAVAILABLE' });
        expect(mockDb.checkoutOrder.findFirst).not.toHaveBeenCalled();
    });
});
