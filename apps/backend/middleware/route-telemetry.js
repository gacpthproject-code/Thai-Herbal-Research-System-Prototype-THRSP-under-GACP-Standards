'use strict';

/**
 * In-memory route hit counter. Off unless ENABLE_ROUTE_TELEMETRY=true,
 * so the default path is a single env read and next().
 *
 * When enabled, each finished response increments
 *   (method, routePath) -> { count, lastHitAt }.
 * routePath prefers the Express route template (req.baseUrl + req.route.path)
 * so /applications/:id does not explode into one key per id.
 */

const hits = new Map();

function isRouteTelemetryEnabled() {
    return String(process.env.ENABLE_ROUTE_TELEMETRY || '').trim().toLowerCase() === 'true';
}

function resolveRoutePath(req) {
    if (req.route && req.route.path) {
        const base = req.baseUrl || '';
        const path = req.route.path === '/' ? '' : String(req.route.path);
        return `${base}${path}` || '/';
    }
    const raw = String(req.path || req.originalUrl || '/');
    return raw.split('?')[0] || '/';
}

function routeTelemetry(req, res, next) {
    if (!isRouteTelemetryEnabled()) {
        return next();
    }

    res.on('finish', () => {
        const method = String(req.method || 'GET').toUpperCase();
        const routePath = resolveRoutePath(req);
        const key = `${method} ${routePath}`;
        const current = hits.get(key) || { method, routePath, count: 0, lastHitAt: null };
        current.count += 1;
        current.lastHitAt = new Date().toISOString();
        hits.set(key, current);
    });

    return next();
}

function getRouteTelemetrySummary() {
    const routes = Array.from(hits.values())
        .map((row) => ({
            method: row.method,
            routePath: row.routePath,
            count: row.count,
            lastHitAt: row.lastHitAt,
        }))
        .sort((a, b) => b.count - a.count || a.routePath.localeCompare(b.routePath));

    return {
        enabled: isRouteTelemetryEnabled(),
        routeCount: routes.length,
        routes,
    };
}

function resetRouteTelemetry() {
    hits.clear();
}

module.exports = {
    routeTelemetry,
    getRouteTelemetrySummary,
    resetRouteTelemetry,
    isRouteTelemetryEnabled,
};
