'use strict';

/**
 * Sets `Server-Timing: app;dur=<ms>` on every response.
 *
 * Duration is measured with process.hrtime.bigint() from the moment this
 * middleware runs until headers are written. The hook is writeHead, which
 * Node calls before the first byte leaves, so the header is present on
 * success, error, and empty responses alike. No extra dependency.
 *
 * If Server-Timing is already set (string or string[]), the app metric is
 * appended so later db;dur= / cache;dur= entries compose instead of being
 * overwritten.
 */

function existingServerTiming(res) {
    const existing = res.getHeader('Server-Timing');
    if (existing == null || existing === '') {
        return '';
    }
    if (Array.isArray(existing)) {
        return existing.filter(Boolean).map(String).join(', ');
    }
    return String(existing);
}

function serverTiming(req, res, next) {
    const startNs = process.hrtime.bigint();
    const originalWriteHead = res.writeHead;

    res.writeHead = function writeHeadWithServerTiming(...args) {
        if (!res.headersSent) {
            const durMs = Number(process.hrtime.bigint() - startNs) / 1e6;
            const metric = `app;dur=${durMs.toFixed(3)}`;
            const prior = existingServerTiming(res);
            res.setHeader('Server-Timing', prior ? `${prior}, ${metric}` : metric);
        }
        return originalWriteHead.apply(this, args);
    };

    next();
}

module.exports = serverTiming;
