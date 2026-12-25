/**
 * Production CSP must not admit 'unsafe-eval' or http://localhost:.
 *
 * @jest-environment node
 */

import { afterAll, describe, expect, it, jest } from '@jest/globals';

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_BACKEND = process.env.NEXT_PUBLIC_BACKEND_ORIGIN;

function cspFor(nodeEnv: string): string {
    process.env.NODE_ENV = nodeEnv;
    process.env.NEXT_PUBLIC_BACKEND_ORIGIN = 'https://gacpth.com';
    let header = '';
    jest.isolateModules(() => {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        header = (require('@/middleware') as typeof import('@/middleware')).securityHeaders['Content-Security-Policy'];
    });
    return header;
}

describe('Production CSP hardening', () => {
    afterAll(() => {
        process.env.NODE_ENV = ORIGINAL_NODE_ENV;
        if (ORIGINAL_BACKEND === undefined) delete process.env.NEXT_PUBLIC_BACKEND_ORIGIN;
        else process.env.NEXT_PUBLIC_BACKEND_ORIGIN = ORIGINAL_BACKEND;
    });

    it('omits unsafe-eval and http://localhost: in production', () => {
        const csp = cspFor('production');
        expect(csp).not.toContain("'unsafe-eval'");
        expect(csp).not.toContain('http://localhost:');
        expect(csp).toContain("script-src 'self'");
        expect(csp).toContain('https://api.stripe.com');
    });
});
