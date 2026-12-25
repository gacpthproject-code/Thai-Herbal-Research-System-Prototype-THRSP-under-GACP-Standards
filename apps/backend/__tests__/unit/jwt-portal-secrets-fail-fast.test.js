'use strict';

/**
 * Per-portal JWT secret fail-fast validation for production/staging.
 */

const { assertPortalJwtSecrets } = require('../../config/jwt-security');

const HEALTH = 'health-portal-secret-32-bytes-minimum!!';
const PROVIDER = 'provider-portal-secret-32-bytes-ok!!!!';
const PLACEHOLDER = 'change_this_to_a_secure_random_string';
const SHORT = 'short-secret';

describe('assertPortalJwtSecrets', () => {
    it('throws in production when the health secret is missing', () => {
        expect(() => assertPortalJwtSecrets({
            NODE_ENV: 'production',
            PROVIDER_JWT_SECRET: PROVIDER,
        })).toThrow(/HEALTH_JWT_SECRET/);
    });

    it('throws in production when the provider secret is missing', () => {
        expect(() => assertPortalJwtSecrets({
            NODE_ENV: 'production',
            HEALTH_JWT_SECRET: HEALTH,
        })).toThrow(/PROVIDER_JWT_SECRET/);
    });

    it('throws in staging when a secret is shorter than 32 bytes', () => {
        expect(() => assertPortalJwtSecrets({
            NODE_ENV: 'staging',
            HEALTH_JWT_SECRET: SHORT,
            PROVIDER_JWT_SECRET: PROVIDER,
        })).toThrow(/weak, a placeholder, or shorter than 32 bytes/);
    });

    it('throws in production when a placeholder secret is used', () => {
        expect(() => assertPortalJwtSecrets({
            NODE_ENV: 'production',
            HEALTH_JWT_SECRET: PLACEHOLDER,
            PROVIDER_JWT_SECRET: PROVIDER,
        })).toThrow(/weak, a placeholder, or shorter than 32 bytes/);
    });

    it('throws in production when the two portal secrets are identical', () => {
        expect(() => assertPortalJwtSecrets({
            NODE_ENV: 'production',
            HEALTH_JWT_SECRET: HEALTH,
            PROVIDER_JWT_SECRET: HEALTH,
        })).toThrow(/must be distinct/);
    });

    it('succeeds in production with distinct strong secrets', () => {
        expect(() => assertPortalJwtSecrets({
            NODE_ENV: 'production',
            HEALTH_JWT_SECRET: HEALTH,
            PROVIDER_JWT_SECRET: PROVIDER,
        })).not.toThrow();
    });

    it('does not throw in test when secrets are unset', () => {
        expect(() => assertPortalJwtSecrets({
            NODE_ENV: 'test',
        })).not.toThrow();
    });
});
