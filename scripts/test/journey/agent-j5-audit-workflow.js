#!/usr/bin/env node
/**
 * Agent J5 — Audit Workflow Journey
 * Tests: auditor login → dashboard → audits → schedule → analysis → audit log
 */
const { JourneyRunner, api, loginProvider, settleLogin, TEST_ACCOUNTS, waitMs } = require('./journey-helper');

async function main() {
    const j = new JourneyRunner('Agent J5 — Audit Workflow', '🔍');
    console.log(`\n ${j.name}\n`);

    try {
        const auditor = await loginProvider(TEST_ACCOUNTS.auditor);
        const token = settleLogin(j, 'Login as AUDITOR', auditor);
        if (!token) {
            j.skip('Auditor dashboard', 'SKIPPED: no auditor token');
            j.skip('List audits', 'SKIPPED: no auditor token');
            j.skip('Pending audit schedule', 'SKIPPED: no auditor token');
            j.skip('Scheduled audits', 'SKIPPED: no auditor token');
            j.skip('Site analysis types', 'SKIPPED: no auditor token');
            j.skip('Reassignable audits', 'SKIPPED: no auditor token');
            j.skip('System audit log', 'SKIPPED: no auditor token');
            j.skip('Audit statistics', 'SKIPPED: no auditor token');
            j.skip('Review criteria', 'SKIPPED: no auditor token');
            j.printReport();
            return process.exit(j.failCount > 0 ? 1 : 0);
        }

        await waitMs(300);

        const dash = await api('GET', '/provider/auditor/dashboard', { token });
        if (dash.status === 200) j.pass('Auditor dashboard', `status: ${dash.status}`);
        else j.fail('Auditor dashboard', `status: ${dash.status}`);

        const audits = await api('GET', '/audits', { token });
        if (audits.status === 200) j.pass('List audits', `status: ${audits.status}`);
        else j.fail('List audits', `status: ${audits.status}`);

        const pending = await api('GET', '/audits/pending-schedule', { token });
        if (pending.status === 200) j.pass('Pending audit schedule', `status: ${pending.status}`);
        else j.fail('Pending audit schedule', `status: ${pending.status}`);

        const scheduled = await api('GET', '/audits/scheduled', { token });
        if (scheduled.status === 200) j.pass('Scheduled audits', `status: ${scheduled.status}`);
        else j.fail('Scheduled audits', `status: ${scheduled.status}`);

        const analysisTypes = await api('GET', '/site-analyses/types', { token });
        if (analysisTypes.status === 200) j.pass('Site analysis types', `status: ${analysisTypes.status}`);
        else j.fail('Site analysis types', `status: ${analysisTypes.status}`);

        const reassignable = await api('GET', '/audits/reassign/reassignable', { token });
        if (reassignable.status === 200) j.pass('Reassignable audits', `status: ${reassignable.status}`);
        else j.fail('Reassignable audits', `status: ${reassignable.status}`);

        const auditLog = await api('GET', '/audit', { token });
        if (auditLog.status === 200) j.pass('System audit log', `status: ${auditLog.status}`);
        else j.fail('System audit log', `status: ${auditLog.status}`);

        const auditStats = await api('GET', '/audit/stats', { token });
        if (auditStats.status === 200) j.pass('Audit statistics', `status: ${auditStats.status}`);
        else j.fail('Audit statistics', `status: ${auditStats.status}`);

        const criteria = await api('GET', '/criteria', { token });
        if (criteria.status === 200 && criteria.data?.success === true && Array.isArray(criteria.data?.data)) {
            j.pass('Review criteria', `status: ${criteria.status}`);
        } else {
            j.fail('Review criteria', `expected 200 success with data[], got status ${criteria.status}`);
        }
    } catch (err) {
        j.fail('Unexpected error', err.message);
    }

    j.printReport();
    process.exit(j.failCount > 0 ? 1 : 0);
}

main().catch(err => { console.error('Fatal:', err); process.exit(2); });
