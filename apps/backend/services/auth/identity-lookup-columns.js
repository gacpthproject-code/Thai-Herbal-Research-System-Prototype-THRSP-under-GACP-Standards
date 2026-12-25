'use strict';

/**
 * คอลัมน์ที่ทำให้ "เลขประจำตัวหนึ่งเลข" ค้นหาเจอ
 *
 * แถวผู้ใช้จะถูกค้นหาตอนล็อกอินด้วยคอลัมน์ค้นหา ไม่ใช่ด้วยเลขที่มองเห็น · เขียนเลขลงไปแล้วลืม
 * เขียนคอลัมน์ค้นหา = สร้างบัญชีที่ล็อกอินไม่ได้ โดยที่ไม่มีอะไรฟ้องจนกว่าจะมีคนมากด
 *
 * เกิดขึ้นมาแล้วสองแบบจากสาเหตุเดียวกัน (2026-09-07):
 *   · แถวเก่าที่มีอยู่ก่อนเปิดธง AUTH_LOOKUP_USE_HMAC — ซ่อมด้วย backfill-national-id-hmac.js
 *   · แถวใหม่ที่ seed สร้าง — prisma/seed-gacp.js เขียนแต่ *Hash ไม่เขียน *Hmac ⇒ ทุกบัญชี
 *     ที่ seed สร้างบนเครื่องที่เปิดธง จะล็อกอินไม่ได้ตั้งแต่วินาทีแรก
 *
 * ที่นี่คือคำตอบเดียวของคำถาม "เลขนี้ต้องลงคอลัมน์ไหนบ้าง" ทั้งประตูสมัครสมาชิกและ seed
 * เรียกอันเดียวกัน จะได้ไม่มีทางตอบต่างกันอีก
 *
 * @module services/auth/identity-lookup-columns
 */

const crypto = require('crypto');
const { computeLookupHmac } = require('../../utils/field-encryption');
const { isWeakJwtSecret } = require('../../config/jwt-security');

const AUTH_TYPE_HEALTH = 'HEALTH_ID';
const AUTH_TYPE_PROVIDER = 'PROVIDER_ID';

const MIN_LOOKUP_HMAC_SECRET_BYTES = 32;

function isDeployedNodeEnv(nodeEnv) {
    return nodeEnv === 'production' || nodeEnv === 'staging';
}

/**
 * ธงเดียวกับที่ประตูล็อกอินใช้ตัดสินว่าจะค้นหาจากคอลัมน์ไหน
 *
 * Explicit "true"/"false" always wins. When unset:
 *   - production / staging → ON (fail-closed default)
 *   - development / test → OFF (legacy SHA-256 columns; existing tests stay green)
 */
function hmacLookupEnabled(env = process.env) {
    const raw = env.AUTH_LOOKUP_USE_HMAC;
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        const nodeEnv = env.NODE_ENV || process.env.NODE_ENV;
        return isDeployedNodeEnv(nodeEnv);
    }
    return String(raw) === 'true';
}

/**
 * Secret that `computeLookupHmac` will actually key off: dedicated
 * AUTH_LOOKUP_HMAC_KEY when set, otherwise ENCRYPTION_KEY.
 */
function resolveAuthLookupHmacSecret(env = process.env) {
    const dedicated = env.AUTH_LOOKUP_HMAC_KEY;
    if (dedicated !== undefined && dedicated !== null && String(dedicated).length > 0) {
        return String(dedicated);
    }
    return env.ENCRYPTION_KEY ? String(env.ENCRYPTION_KEY) : '';
}

/**
 * Production/staging refuse to start when HMAC lookup is on and the key is
 * missing or shorter than 32 bytes. Dev/test stay ergonomic.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @throws {Error}
 */
function assertAuthLookupHmacReady(env = process.env) {
    const nodeEnv = env.NODE_ENV || process.env.NODE_ENV || 'development';
    if (!isDeployedNodeEnv(nodeEnv)) {
        return;
    }
    if (!hmacLookupEnabled(env)) {
        return;
    }
    const secret = resolveAuthLookupHmacSecret(env);
    const bytes = Buffer.byteLength(secret, 'utf8');
    if (!secret || bytes < MIN_LOOKUP_HMAC_SECRET_BYTES) {
        throw new Error(
            'CRITICAL: AUTH_LOOKUP_USE_HMAC is enabled in production/staging, but the lookup HMAC '
            + 'secret (AUTH_LOOKUP_HMAC_KEY, or ENCRYPTION_KEY when the dedicated key is unset) is '
            + `missing or shorter than ${MIN_LOOKUP_HMAC_SECRET_BYTES} bytes.`,
        );
    }
    if (isWeakJwtSecret(secret) || isPlaceholderSecret(secret)) {
        throw new Error(
            'CRITICAL: AUTH_LOOKUP_HMAC_KEY (or ENCRYPTION_KEY) is weak, a placeholder, or shorter than 32 bytes.',
        );
    }
}

/** Example values shipped in .env.example and other obvious stand-ins. */
function isPlaceholderSecret(secret) {
    const value = String(secret || '');
    return /must[_-]?be[_-]?32/i.test(value)
        || /random[_-]?string/i.test(value)
        || /not[_-]?for[_-]?production/i.test(value);
}

/**
 * ทุกคอลัมน์ค้นหาที่ต้องเขียนคู่กับเลขหนึ่งเลข
 *
 * *Hash (SHA-256 เปล่า) เขียนเสมอ — เป็นของเดิมและยังมีคนอ่านอยู่
 * *Hmac (มีคีย์) เขียนเพิ่มเมื่อธงเปิด — เป็นคอลัมน์ที่ล็อกอินใช้จริงตอนนั้น
 *
 * @param {string|null|undefined} identityNumber  เลขบัตรประชาชน หรือรหัสพนักงาน
 * @param {'HEALTH_ID'|'PROVIDER_ID'} authType
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Record<string, string|null>}
 */
function identityLookupColumns(identityNumber, authType, env = process.env) {
    if (!identityNumber) {
        return { idCardHash: null, healthIdHash: null, providerIdHash: null };
    }

    const idCardHash = crypto.createHash('sha256').update(identityNumber).digest('hex');
    const columns = {
        idCardHash,
        healthIdHash: authType === AUTH_TYPE_HEALTH ? idCardHash : null,
        providerIdHash: authType === AUTH_TYPE_PROVIDER ? idCardHash : null,
    };

    if (hmacLookupEnabled(env)) {
        const idCardHmac = computeLookupHmac(identityNumber);
        columns.idCardHmac = idCardHmac;
        columns.healthIdHmac = authType === AUTH_TYPE_HEALTH ? idCardHmac : null;
        columns.providerIdHmac = authType === AUTH_TYPE_PROVIDER ? idCardHmac : null;
    }

    return columns;
}

module.exports = {
    AUTH_TYPE_HEALTH,
    AUTH_TYPE_PROVIDER,
    MIN_LOOKUP_HMAC_SECRET_BYTES,
    hmacLookupEnabled,
    resolveAuthLookupHmacSecret,
    assertAuthLookupHmacReady,
    identityLookupColumns,
    isPlaceholderSecret,
};
