# THRSP Architecture

Tool-agnostic map of the runtime system. Invariants below are pinned by tests and schema; do not weaken them in application code.

## What this system is

THRSP is a pre-production GACP certification platform for Thai herbs (including controlled herbs). Applicants file and pay; officers review documents, inspect sites, and issue certificates. Traceability runs back to the plot. Runtime apps: `apps/backend` (Express + Prisma + PostgreSQL) and `apps/web-app` (Next.js). Package manager: pnpm. Node: 24.x.

## Eight contract prototypes (C05F680149)

| # | Surface | Door / home |
|---|---|---|
| 1 | GACP standards analyzer (Thai / WHO / ASEAN) | `/api/standards` · `services/standards-analyzer-service.js` |
| 2 | Demand survey + expert interviews | `/api/surveys` · `services/survey-service.js` |
| 3 | Stakeholder text-mining / insight | `/api/surveys/insights` · `services/stakeholder-insight-service.js` |
| 4 | Platform architecture (RBAC, field encryption, hash-chain) | this file + `shared/canonical-rbac.js` |
| 5 | Herb knowledge base (6 species × 300 entries) | `/api/herbs` · `services/herb-knowledge-service.js` |
| 6 | Image assessment (3 modules, 7 diseases, KPI ≥ 85%) | `/api/image-assessment` |
| 7 | Traceability + public QR | `/api/trace` · `services/trace-service.js` |
| 8 | Knowledge / SOP / training | `/api` training + SOP document routes |

Annex 4 dataset export is a separate contract surface: `/api/datasets`.

## ISO/IEC 17065 §7.6 impartiality

Evaluation and certification decision are separate acts by separate people.

- `FIELD_INSPECTOR` records the on-site result (`auditorId`).
- `CERTIFICATE_APPROVER` decides certification (`headAuditorId`).
- The same person must not hold both roles on one application.
- Pin: `certificationDecisionRefusal()` and `buildTransitionUpdate()` refuse `APPROVED` when `auditorId === actorId`.
- Test: `apps/backend/__tests__/unit/phase0-iso-17065-separation.test.js`.

## PDPA consent ledger

`UserConsentEvent` (`user_consent_events`) is append-only. Migration `20261105120000_user_consent_events` installs:

- `user_consent_events_append_only` — BEFORE UPDATE OR DELETE
- `user_consent_events_no_truncate` — BEFORE TRUNCATE

A grant or withdrawal is a new row. Existing rows are never updated or deleted.

## Certificate scope

`Certificate.scopes` is a `CertificateScope[]` relation. One certificate covers one cultivation area type (`OUTDOOR` | `GREENHOUSE` | `INDOOR`). Scope is a snapshot of what was certified, pointing back at the inspection that proved it (ISO/IEC 17065 §7.7.1). Expiry lives on `Certificate.expiryDate`, not on the scope row.

## Data Lake contract (5 domains + 3 deletion lists)

Source of truth: `apps/backend/data/datasets/dataset-domains.js`.

Published domains (`DATASET_DOMAINS`):

1. `cultivation-logs`
2. `harvest-batches`
3. `trace-scans`
4. `survey-responses`
5. `survey-questions`

Deletion / withdrawal lists (`DATASET_LISTS`):

1. `cultivation-logs/deleted`
2. `harvest-batches/deleted`
3. `survey-responses/withdrawn`

Export publishes only these keys. Survey answers leave only under an accepted research-consent notice version.

## Canonical HTTP mounts

- Calculations: `/api/applications/calculations` (legacy `/api/calculations` is removed).
- Workflow states and edges: `apps/backend/services/workflow-transition-service.js` only.
- Checkout settlement to `SETTLED` happens on the verified Stripe webhook path only.

## Build and test

```bash
pnpm install --frozen-lockfile

# Backend unit tests
cd apps/backend && NODE_ENV=test npx jest --config jest.config.cjs --testPathPatterns '__tests__/unit' --forceExit

# Phase 0 safety net (6 suites)
cd apps/backend && NODE_ENV=test npx jest --config jest.config.cjs \
  --testPathPatterns '__tests__/unit/(server-timing-and-route-telemetry|phase0-iso-17065-separation|phase0-golden-contract-smoke|admin-routes-rbac|admin-requirement-rules-routes|admin-certificates-revise-route)' \
  --no-coverage --forceExit

# Web typecheck
cd apps/web-app && npx tsc -p tsconfig.json --noEmit

# Web E2E (canonical suite)
cd apps/web-app && npx playwright test --config=playwright.config.ts

# Local stack / production stack
docker compose -f docker-compose.yml up -d
docker compose -f docker-compose.yml --profile test up -d
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

Local/dev uses `docker-compose.yml`. Isolated E2E and k6 runs use `--profile test`. Production uses `docker-compose.prod.yml`.
