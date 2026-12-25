'use strict';

/**
 * Public catalog reads: Redis/memory cache + weak ETag + 304.
 * Cache-Control is public so browsers and CDNs may reuse the payload;
 * authenticated and payment doors keep no-store at nginx and in those routers.
 */

const crypto = require('crypto');
const cacheService = require('../services/cache-service');

const PUBLIC_READ_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300';
const DEFAULT_TTL_SECONDS = 120;

function weakEtag(payload) {
    const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const digest = crypto.createHash('sha1').update(body).digest('base64url');
    return `W/"${digest}"`;
}

function ifNoneMatchHits(header, etag) {
    if (!header || !etag) {
        return false;
    }
    return String(header)
        .split(',')
        .map((token) => token.trim())
        .some((token) => token === '*' || token === etag);
}

function sendPublicJson(req, res, payload) {
    const etag = weakEtag(payload);
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', PUBLIC_READ_CACHE_CONTROL);
    if (ifNoneMatchHits(req.headers['if-none-match'], etag)) {
        return res.status(304).end();
    }
    return res.status(200).json(payload);
}

async function cachedPublicJson(req, res, { key, ttl = DEFAULT_TTL_SECONDS, loader }) {
    const cached = await cacheService.get(key);
    if (cached !== null) {
        return sendPublicJson(req, res, cached);
    }
    const payload = await loader();
    if (payload !== null && payload !== undefined) {
        await cacheService.set(key, payload, ttl);
    }
    return sendPublicJson(req, res, payload);
}

/**
 * Intercepts res.json so existing controllers gain cache + ETag without
 * changing their success body.
 */
function publicReadCache({ keyFromReq, ttl = DEFAULT_TTL_SECONDS }) {
    return async (req, res, next) => {
        const key = typeof keyFromReq === 'function' ? keyFromReq(req) : keyFromReq;
        try {
            const cached = await cacheService.get(key);
            if (cached !== null) {
                sendPublicJson(req, res, cached);
                return;
            }
        } catch (_error) {
            // Cache miss path continues to the origin handler.
        }

        const originalJson = res.json.bind(res);
        res.json = (body) => {
            // Error bodies must never enter the public cache or receive a
            // public Cache-Control / ETag. A later 200 would otherwise replay
            // a 404/500 payload to every caller.
            if (res.statusCode < 200 || res.statusCode >= 300) {
                return originalJson(body);
            }
            Promise.resolve(cacheService.set(key, body, ttl)).catch(() => {});
            const etag = weakEtag(body);
            res.setHeader('ETag', etag);
            res.setHeader('Cache-Control', PUBLIC_READ_CACHE_CONTROL);
            if (ifNoneMatchHits(req.headers['if-none-match'], etag)) {
                res.status(304);
                return res.end();
            }
            return originalJson(body);
        };
        next();
    };
}

module.exports = {
    PUBLIC_READ_CACHE_CONTROL,
    DEFAULT_TTL_SECONDS,
    weakEtag,
    ifNoneMatchHits,
    sendPublicJson,
    cachedPublicJson,
    publicReadCache,
};
