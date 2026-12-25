Phase 1B schema clean + GACP integrity. Destructive drops of unused tables.
Apply with `npx prisma migrate deploy` (or the SQL in `prisma/sql/phase1b_audit_logs_append_only.sql` for trigger/index hardening on an already-migrated Supabase database).
