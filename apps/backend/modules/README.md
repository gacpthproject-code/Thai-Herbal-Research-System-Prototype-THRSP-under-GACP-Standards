# `apps/backend/modules/`

Live domain module:

- `billing/` — fee calculation and payment constants. Public API is the barrel `modules/billing`. Internals stay under `modules/billing/internal/` and are guarded by `gacp/no-cross-module-internal`.

Empty Phase A6 placeholder barrels (`application`, `audit`, `certificate`, `document`, `identity`, `public`) were removed. Runtime code continues to import those domains from `services/` and `routes/`.
