'use strict';

/**
 * Read-only admin summary of the in-memory route hit counter.
 * Auth is inherited from the parent admin router
 * (authenticateProvider + requireAdmin).
 */

const express = require('express');
const { getRouteTelemetrySummary } = require('../../../middleware/route-telemetry');

const router = express.Router();

router.get('/', (_req, res) => {
    res.json({
        success: true,
        data: getRouteTelemetrySummary(),
    });
});

module.exports = router;
