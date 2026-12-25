'use strict';

/**
 * Phase 2A: ENCRYPTION_KEY and AUTH_LOOKUP_HMAC_KEY placeholder rejection
 * in production/staging. development and test stay ergonomic.
 */

const { validateEnvironment } = require('../../config/env-validator');
const { assertAuthLookupHmacReady } = require('../../services/auth/identity-lookup-columns');

const STRONG = 'k'.repeat(40);
const PLACEHOLDER = 'change_this_to_a_secure_random_string_xxxx';
const EXAMPLE_ENCRYPTION = 'must_be_32_bytes_long_random_string_!!!';

function withEnv(vars, fn) {
    const saved = process.env;
    process.env = { ...vars };
    try {
        return fn();
    } finally {
        process.env = saved;
    }
}

describe('ENCRYPTION_KEY placeholder rejection', () => {
    test.each(['production', 'staging'])('rejects a JWT-style placeholder in %s', (mode) => {
        const result = withEnv({
            NODE_ENV: mode,
            DATABASE_URL: 'postgresql://u:p@db.example.test:5432/gacp',
            REDIS_URL: 'redis://redis.example.test:6379',
            ENCRYPTION_KEY: PLACEHOLDER,
            HEALTH_JWT_SECRET: 'h'.repeat(40),
            PROVIDER_JWT_SECRET: 'p'.repeat(40),
            AUTH_LOOKUP_USE_HMAC: 'false',
        }, () => validateEnvironment(mode));
        expect(result.isValid).toBe(false);
        expect(result.errors.join('\n')).toMatch(/ENCRYPTION_KEY is weak, a placeholder/);
    });

    test.each(['production', 'staging'])('rejects the .env.example ENCRYPTION_KEY in %s', (mode) => {
        const result = withEnv({
            NODE_ENV: mode,
            DATABASE_URL: 'postgresql://u:p@db.example.test:5432/gacp',
            REDIS_URL: 'redis://redis.example.test:6379',
            ENCRYPTION_KEY: EXAMPLE_ENCRYPTION,
            HEALTH_JWT_SECRET: 'h'.repeat(40),
            PROVIDER_JWT_SECRET: 'p'.repeat(40),
            AUTH_LOOKUP_USE_HMAC: 'false',
        }, () => validateEnvironment(mode));
        expect(result.isValid).toBe(false);
        expect(result.errors.join('\n')).toMatch(/ENCRYPTION_KEY is weak, a placeholder/);
    });

    test('accepts a strong ENCRYPTION_KEY in production', () => {
        const result = withEnv({
            NODE_ENV: 'production',
            DATABASE_URL: 'postgresql://u:p@db.example.test:5432/gacp',
            REDIS_URL: 'redis://redis.example.test:6379',
            ENCRYPTION_KEY: STRONG,
            HEALTH_JWT_SECRET: 'h'.repeat(40),
            PROVIDER_JWT_SECRET: 'p'.repeat(40),
            AUTH_LOOKUP_USE_HMAC: 'false',
        }, () => validateEnvironment('production'));
        expect(result.errors.filter((e) => /ENCRYPTION_KEY is weak/.test(e))).toEqual([]);
    });

    test('does not reject placeholders in development or test', () => {
        for (const mode of ['development', 'test']) {
            const result = withEnv({
                NODE_ENV: mode,
                ENCRYPTION_KEY: EXAMPLE_ENCRYPTION,
            }, () => validateEnvironment(mode));
            expect(result.errors.filter((e) => /ENCRYPTION_KEY is weak/.test(e))).toEqual([]);
        }
    });
});

describe('AUTH_LOOKUP_HMAC_KEY placeholder rejection', () => {
    test.each(['production', 'staging'])('assertAuthLookupHmacReady throws on a placeholder in %s', (mode) => {
        expect(() => assertAuthLookupHmacReady({
            NODE_ENV: mode,
            AUTH_LOOKUP_USE_HMAC: 'true',
            AUTH_LOOKUP_HMAC_KEY: PLACEHOLDER,
        })).toThrow(/weak, a placeholder/);
    });

    test('assertAuthLookupHmacReady throws when ENCRYPTION_KEY fallback is the example value', () => {
        expect(() => assertAuthLookupHmacReady({
            NODE_ENV: 'production',
            ENCRYPTION_KEY: EXAMPLE_ENCRYPTION,
        })).toThrow(/weak, a placeholder/);
    });

    test('does not throw in test when the key is a placeholder', () => {
        expect(() => assertAuthLookupHmacReady({
            NODE_ENV: 'test',
            AUTH_LOOKUP_HMAC_KEY: PLACEHOLDER,
        })).not.toThrow();
    });
});
