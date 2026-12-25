-- Phase 1B hardening script for Supabase project zmlzgxodgggiyutpqxuz
-- (and any other PostgreSQL that already has the Phase 1B columns).
--
-- Creates the append-only triggers on audit_logs, following the same
-- pattern as user_consent_events (migration 20261105120000) and
-- special_holidays (migration 20261007100000): BEFORE UPDATE OR DELETE
-- per row, BEFORE TRUNCATE per statement, RAISE EXCEPTION.
--
-- Also (re)creates the Phase 1B composite indexes if they are missing.
--
-- Safe to re-run: CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS,
-- CREATE INDEX IF NOT EXISTS.
--
-- Rollback (manual):
--   DROP TRIGGER IF EXISTS "audit_logs_append_only" ON "audit_logs";
--   DROP TRIGGER IF EXISTS "audit_logs_no_truncate" ON "audit_logs";
--   DROP FUNCTION IF EXISTS "audit_logs_refuse_change"();

CREATE OR REPLACE FUNCTION "audit_logs_refuse_change"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only: % refused', TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$;

DROP TRIGGER IF EXISTS "audit_logs_append_only" ON "audit_logs";
CREATE TRIGGER "audit_logs_append_only"
    BEFORE UPDATE OR DELETE ON "audit_logs"
    FOR EACH ROW EXECUTE FUNCTION "audit_logs_refuse_change"();

DROP TRIGGER IF EXISTS "audit_logs_no_truncate" ON "audit_logs";
CREATE TRIGGER "audit_logs_no_truncate"
    BEFORE TRUNCATE ON "audit_logs"
    FOR EACH STATEMENT EXECUTE FUNCTION "audit_logs_refuse_change"();

CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_recordedAt_idx"
    ON "audit_logs" ("organizationId", "recordedAt" DESC);
CREATE INDEX IF NOT EXISTS "audit_logs_isBackdated_recordedAt_idx"
    ON "audit_logs" ("isBackdated", "recordedAt" DESC);
CREATE INDEX IF NOT EXISTS "herb_knowledge_entries_speciesId_verificationStatus_idx"
    ON "herb_knowledge_entries" ("speciesId", "verificationStatus");
CREATE INDEX IF NOT EXISTS "applications_organizationId_status_idx"
    ON "applications" ("organizationId", "status");
CREATE INDEX IF NOT EXISTS "applications_status_updatedAt_idx"
    ON "applications" ("status", "updatedAt" DESC);
CREATE INDEX IF NOT EXISTS "batch_lab_results_harvestBatchId_reportedAt_idx"
    ON "batch_lab_results" ("harvestBatchId", "reportedAt");
CREATE INDEX IF NOT EXISTS "batch_lab_results_coaExpiresAt_idx"
    ON "batch_lab_results" ("coaExpiresAt");
