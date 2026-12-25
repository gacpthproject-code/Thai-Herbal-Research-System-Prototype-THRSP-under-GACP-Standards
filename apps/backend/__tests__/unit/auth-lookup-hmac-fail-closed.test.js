'use strict';

/**
 * AUTH_LOOKUP_USE_HMAC fail-closed startup guard.
 * Production/staging refuse to boot when HMAC lookup is on and the key is
 * missing or shorter than 32 bytes. Test/dev stay ergonomic.
 */

const {
    hmacLookupEnabled,
    assertAuthLookupHmacReady,
    resolveAuthLookupHmacSecret,
} = require('../../services/auth/identity-lookup-columns');

const STRONG_KEY = 'a'.repeat(32);
const SHORT_KEY = 'too-short-to-be-a-hmac-key';

describe('AUTH_LOOKUP_USE_HMAC defaults', () => {
    it('defaults ON in production when the flag is unset', () => {
        expect(hmacLookupEnabled({ NODE_ENV: 'production' })).toBe(true);
    });

    it('defaults ON in staging when the flag is unset', () => {
        expect(hmacLookupEnabled({ NODE_ENV: 'staging' })).toBe(true);
    });

    it('defaults OFF in test and development when the flag is unset', () => {
        expect(hmacLookupEnabled({ NODE_ENV: 'test' })).toBe(false);
        expect(hmacLookupEnabled({ NODE_ENV: 'development' })).toBe(false);
    });

    it('honours an explicit false even in production', () => {
        expect(hmacLookupEnabled({ NODE_ENV: 'production', AUTH_LOOKUP_USE_HMAC: 'false' })).toBe(false);
    });
});

describe('assertAuthLookupHmacReady', () => {
    it('throws in production when HMAC lookup is on and the secret is missing', () => {
        expect(() => assertAuthLookupHmacReady({
            NODE_ENV: 'production',
            AUTH_LOOKUP_USE_HMAC: 'true',
        })).toThrow(/missing or shorter than 32 bytes/);
    });

    it('throws in staging when the secret is shorter than 32 bytes', () => {
        expect(() => assertAuthLookupHmacReady({
            NODE_ENV: 'staging',
            AUTH_LOOKUP_USE_HMAC: 'true',
            ENCRYPTION_KEY: SHORT_KEY,
        })).toThrow(/missing or shorter than 32 bytes/);
    });

    it('throws when a dedicated AUTH_LOOKUP_HMAC_KEY is set but short', () => {
        expect(() => assertAuthLookupHmacReady({
            NODE_ENV: 'production',
            AUTH_LOOKUP_HMAC_KEY: SHORT_KEY,
            ENCRYPTION_KEY: STRONG_KEY,
        })).toThrow(/missing or shorter than 32 bytes/);
    });

    it('succeeds in production with a ≥32-byte ENCRYPTION_KEY', () => {
        expect(() => assertAuthLookupHmacReady({
            NODE_ENV: 'production',
            ENCRYPTION_KEY: STRONG_KEY,
        })).not.toThrow();
        expect(resolveAuthLookupHmacSecret({ ENCRYPTION_KEY: STRONG_KEY })).toBe(STRONG_KEY);
    });

    it('succeeds in production with a ≥32-byte dedicated AUTH_LOOKUP_HMAC_KEY', () => {
        expect(() => assertAuthLookupHmacReady({
            NODE_ENV: 'production',
            AUTH_LOOKUP_HMAC_KEY: STRONG_KEY,
        })).not.toThrow();
    });

    it('does not throw in test even when the secret is missing', () => {
        expect(() => assertAuthLookupHmacReady({
            NODE_ENV: 'test',
        })).not.toThrow();
    });
});
