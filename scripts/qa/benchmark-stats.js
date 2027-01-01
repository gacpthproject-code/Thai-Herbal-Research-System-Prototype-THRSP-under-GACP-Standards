'use strict';

function percentile(sortedValues, p) {
    if (!Array.isArray(sortedValues) || sortedValues.length === 0) {
        return null;
    }
    if (sortedValues.length === 1) {
        return sortedValues[0];
    }
    const rank = (p / 100) * (sortedValues.length - 1);
    const low = Math.floor(rank);
    const high = Math.ceil(rank);
    if (low === high) {
        return sortedValues[low];
    }
    const weight = rank - low;
    return sortedValues[low] * (1 - weight) + sortedValues[high] * weight;
}

function parseServerTiming(header) {
    const parsed = { appDurMs: null, dbDurMs: null, raw: header || null };
    if (!header) {
        return parsed;
    }
    for (const part of String(header).split(',')) {
        const metric = part.trim();
        const match = metric.match(/^([A-Za-z0-9_-]+);dur=([0-9]*\.?[0-9]+)/);
        if (!match) {
            continue;
        }
        const value = Number(match[2]);
        if (match[1] === 'app') {
            parsed.appDurMs = value;
        } else if (match[1] === 'db') {
            parsed.dbDurMs = value;
        }
    }
    return parsed;
}

function summarizeLatencies(samplesMs) {
    const sorted = [...samplesMs].sort((a, b) => a - b);
    return {
        count: sorted.length,
        p50: percentile(sorted, 50),
        p95: percentile(sorted, 95),
        p99: percentile(sorted, 99),
        min: sorted[0] ?? null,
        max: sorted[sorted.length - 1] ?? null,
    };
}

function speedupRatio(beforeMs, afterMs) {
    if (!Number.isFinite(beforeMs) || !Number.isFinite(afterMs) || afterMs === 0) {
        return null;
    }
    return beforeMs / afterMs;
}

function compareReports(before, after) {
    const routes = new Set([
        ...Object.keys(before.routes || {}),
        ...Object.keys(after.routes || {}),
    ]);
    const comparison = {};
    for (const route of routes) {
        const left = before.routes?.[route];
        const right = after.routes?.[route];
        comparison[route] = {
            p50: speedupRatio(left?.latencyMs?.p50, right?.latencyMs?.p50),
            p95: speedupRatio(left?.latencyMs?.p95, right?.latencyMs?.p95),
            p99: speedupRatio(left?.latencyMs?.p99, right?.latencyMs?.p99),
        };
    }
    return comparison;
}

module.exports = {
    percentile,
    parseServerTiming,
    summarizeLatencies,
    speedupRatio,
    compareReports,
};
