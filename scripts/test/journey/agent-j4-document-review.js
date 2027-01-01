#!/usr/bin/env node
/**
 * Agent J4 — Document Review Journey (Provider Reviewer)
 * Tests: reviewer login → dashboard → applications list → criteria
 */
const { JourneyRunner, api, loginProvider, settleLogin, TEST_ACCOUNTS, waitMs } = require('./journey-helper');

function criteriaContractHolds(criteria) {
    return criteria.status === 200
        && criteria.data?.success === true
        && Array.isArray(criteria.data?.data);
}

async function main() {
    const j = new JourneyRunner('Agent J4 — Document Review', '📋');
    console.log(`\n ${j.name}\n`);

    try {
        const reviewer = await loginProvider(TEST_ACCOUNTS.reviewer);
        const token = settleLogin(j, 'Login as REVIEWER', reviewer);
        if (!token) {
            j.skip('Reviewer dashboard', 'SKIPPED: no reviewer token');
            j.skip('List certificates', 'SKIPPED: no reviewer token');
        } else {
            await waitMs(300);

            const dash = await api('GET', '/provider/reviewer/dashboard', { token });
            if (dash.status === 200) {
                j.pass('Reviewer dashboard', `status: ${dash.status}`);
            } else {
                j.fail('Reviewer dashboard', `status: ${dash.status}`);
            }

            const certs = await api('GET', '/certificates', { token });
            if (certs.status === 200) {
                j.pass('List certificates', `status: ${certs.status}`);
            } else {
                j.fail('List certificates', `status: ${certs.status}`);
            }
        }

        const criteria = await api('GET', '/criteria', token ? { token } : {});
        if (criteriaContractHolds(criteria)) {
            j.pass('Get review criteria', `status: ${criteria.status}`);
        } else {
            j.fail('Get review criteria', `expected 200 success with data[], got status ${criteria.status}`);
        }

        const standards = await api('GET', '/standards');
        if (standards.ok) {
            j.pass('Get GACP standards', `status: ${standards.status}`);
        } else {
            j.fail('Get GACP standards', `status: ${standards.status}`);
        }

        const admin = await loginProvider(TEST_ACCOUNTS.admin);
        const adminToken = settleLogin(j, 'Login as ADMIN', admin);
        await waitMs(300);

        if (adminToken) {
            const adminDash = await api('GET', '/provider/admin/dashboard', { token: adminToken });
            if (adminDash.status === 200) {
                j.pass('Admin dashboard', `status: ${adminDash.status}`);
            } else {
                j.fail('Admin dashboard', `status: ${adminDash.status}`);
            }

            const config = await api('GET', '/config/document-slots');
            if (config.status === 200) {
                j.pass('Document slots config', `status: ${config.status}`);
            } else {
                j.fail('Document slots config', `status: ${config.status}`);
            }

            const providers = await api('GET', '/provider', { token: adminToken });
            if (providers.status === 200) {
                j.pass('Get providers list', `status: ${providers.status}`);
            } else {
                j.fail('Get providers list', `status: ${providers.status}`);
            }
        } else {
            j.skip('Admin dashboard', 'SKIPPED: no admin token');
            j.skip('Admin config', 'SKIPPED: no admin token');
            j.skip('Get providers list', 'SKIPPED: no admin token');
        }

        const sysConfig = await api('GET', '/system-config/public');
        if (sysConfig.ok) {
            j.pass('System config (public)', `status: ${sysConfig.status}`);
        } else {
            j.fail('System config (public)', `status: ${sysConfig.status}`);
        }
    } catch (err) {
        j.fail('Unexpected error', err.message);
    }

    j.printReport();
    process.exit(j.failCount > 0 ? 1 : 0);
}

main().catch(err => { console.error('Fatal:', err); process.exit(2); });
