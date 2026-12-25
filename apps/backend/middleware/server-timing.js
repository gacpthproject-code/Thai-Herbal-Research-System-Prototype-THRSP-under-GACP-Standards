'use strict';

/**
 * Sets `Server-Timing: app;dur=<ms>` on every response.
 *
 * Duration is measured with process.hrtime.bigint() from the moment this
 * middleware runs until headers are written. The hook is writeHead, which
 * Node calls before the first byte leaves, so the header is present on
 * success, error, and empty responses alike. No extra dependency.
 */

function serverTiming(req, res, next) {
    const startNs = process.hrtime.bigint();
    const originalWriteHead = res.writeHead;

    res.writeHead = function writeHeadWithServerTiming(...args) {
        if (!res.headersSent) {
            const durMs = Number(process.hrtime.bigint() - startNs) / 1e6;
            res.setHeader('Server-Timing', `app;dur=${durMs.toFixed(3)}`);
        }
        return originalWriteHead.apply(this, args);
    };

    next();
}

module.exports = serverTiming;
