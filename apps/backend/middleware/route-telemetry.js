'use strict';

/**
 * In-memory route hit counter. Off unless ENABLE_ROUTE_TELEMETRY=true,
 * so the default path is a single env read and next().
 *
 * When enabled, each finished response increments
 *   (method, routePath) -> { count, lastHitAt }.
 * routePath prefers the Express route template (req.baseUrl + req.route.path)
 * so /applications/:id does not explode into one key per id.
 *
 * Unmatched requests (404 scans) collapse to __UNMATCHED__. A hard cap of
 * MAX_ROUTE_KEYS keeps the Map from growing without bound; new keys past
 * the cap land in __OVERFLOW__.
 */

const hits = new Map();
const MAX_ROUTE_KEYS = 1000;
const UNMATCHED_ROUTE = '__UNMATCHED__';
const OVERFLOW_ROUTE = '__OVERFLOW__';

function isRouteTelemetryEnabled() {
    return String(process.env.ENABLE_ROUTE_TELEMETRY || '').trim().toLowerCase() === 'true';
}

function resolveRoutePath(req) {
    if (!req.route) {
        return UNMATCHED_ROUTE;
    }
    if (req.route.path) {
        const base = req.baseUrl || '';
        const path = req.route.path === '/' ? '' : String(req.route.path);
        return `${base}${path}` || '/';
    }
    return UNMATCHED_ROUTE;
}

function recordHit(method, routePath) {
    let path = routePath;
    let key = `${method} ${path}`;
    if (!hits.has(key) && hits.size >= MAX_ROUTE_KEYS) {
        path = OVERFLOW_ROUTE;
        key = `${method} ${path}`;
    }
    const current = hits.get(key) || { method, routePath: path, count: 0, lastHitAt: null };
    current.count += 1;
    current.lastHitAt = new Date().toISOString();
    hits.set(key, current);
}

function routeTelemetry(req, res, next) {
    if (!isRouteTelemetryEnabled()) {
        return next();
    }

    res.on('finish', () => {
        const method = String(req.method || 'GET').toUpperCase();
        recordHit(method, resolveRoutePath(req));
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
    MAX_ROUTE_KEYS,
    UNMATCHED_ROUTE,
    OVERFLOW_ROUTE,
};
