-- Phase 1B: drop dead/out-of-scope models, add GACP integrity columns,
-- append-only audit_logs, composite indexes.
-- Target: PostgreSQL (including Supabase project zmlzgxodgggiyutpqxuz).
--
-- Rollback (manual, destructive of new columns only after dropping triggers):
--   see prisma/sql/phase1b_audit_logs_append_only.sql header.

-- ── Drop FKs / tables for removed models ──────────────────────────────────
DROP TABLE IF EXISTS "journal_lines" CASCADE;
DROP TABLE IF EXISTS "journal_entries" CASCADE;
DROP TABLE IF EXISTS "manual_journal_entry_drafts" CASCADE;
DROP TABLE IF EXISTS "period_closes" CASCADE;
DROP TABLE IF EXISTS "purchase_invoices" CASCADE;
DROP TABLE IF EXISTS "debit_notes" CASCADE;
DROP TABLE IF EXISTS "payment_reminder_logs" CASCADE;
DROP TABLE IF EXISTS "checkout_documents" CASCADE;
DROP TABLE IF EXISTS "bank_accounts" CASCADE;
DROP TABLE IF EXISTS "audit_scope_results" CASCADE;
DROP TABLE IF EXISTS "care_logs" CASCADE;
DROP TABLE IF EXISTS "meeting_rooms" CASCADE;
DROP TABLE IF EXISTS "drying_temperatures" CASCADE;
DROP TABLE IF EXISTS "drying_humidity" CASCADE;
DROP TABLE IF EXISTS "drying_dark_rooms" CASCADE;
DROP TABLE IF EXISTS "curing_processes" CASCADE;
DROP TABLE IF EXISTS "packaging_details" CASCADE;
DROP TABLE IF EXISTS "drying_processes" CASCADE;
DROP TABLE IF EXISTS "growing_media" CASCADE;

-- ── Enums ────────────────────────────────────────────────────────────────
DO $$ BEGIN
    CREATE TYPE "HerbVerificationStatus" AS ENUM ('AI_DRAFT', 'CITED', 'SSRU_VERIFIED', 'REJECTED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    CREATE TYPE "NonConformitySeverity" AS ENUM ('CRITICAL', 'MAJOR', 'MINOR');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ── Herb knowledge integrity ─────────────────────────────────────────────
ALTER TABLE "herb_species"
    ADD COLUMN IF NOT EXISTS "genus" TEXT,
    ADD COLUMN IF NOT EXISTS "species" TEXT,
    ADD COLUMN IF NOT EXISTS "subspecies" TEXT,
    ADD COLUMN IF NOT EXISTS "author" TEXT,
    ADD COLUMN IF NOT EXISTS "thaiName" TEXT,
    ADD COLUMN IF NOT EXISTS "partUsed" TEXT,
    ADD COLUMN IF NOT EXISTS "pharmacopoeiaRef" TEXT,
    ADD COLUMN IF NOT EXISTS "activeMarkers" TEXT;

ALTER TABLE "herb_knowledge_entries"
    ADD COLUMN IF NOT EXISTS "speciesId" TEXT,
    ADD COLUMN IF NOT EXISTS "verificationStatus" "HerbVerificationStatus" NOT NULL DEFAULT 'AI_DRAFT',
    ADD COLUMN IF NOT EXISTS "verifiedBy" TEXT,
    ADD COLUMN IF NOT EXISTS "verifiedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "sourceDoc" TEXT,
    ADD COLUMN IF NOT EXISTS "sourceUrl" TEXT,
    ADD COLUMN IF NOT EXISTS "accessedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "contentHash" TEXT;

UPDATE "herb_knowledge_entries" e
SET "speciesId" = s."id"
FROM "herb_species" s
WHERE e."herbCode" = s."code" AND e."speciesId" IS NULL;

DO $$ BEGIN
    ALTER TABLE "herb_knowledge_entries"
        ADD CONSTRAINT "herb_knowledge_entries_speciesId_fkey"
        FOREIGN KEY ("speciesId") REFERENCES "herb_species"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS "herb_knowledge_entries_speciesId_verificationStatus_idx"
    ON "herb_knowledge_entries" ("speciesId", "verificationStatus");
CREATE INDEX IF NOT EXISTS "herb_knowledge_entries_herbCode_verificationStatus_idx"
    ON "herb_knowledge_entries" ("herbCode", "verificationStatus");

-- Cited seed rows (source contains a URL) become CITED.
UPDATE "herb_knowledge_entries"
SET "verificationStatus" = 'CITED'
WHERE "source" LIKE '%://%' AND "verificationStatus" = 'AI_DRAFT';

-- ── Farm audit NC severity ───────────────────────────────────────────────
ALTER TABLE "farm_audit_checklist_items"
    ADD COLUMN IF NOT EXISTS "ncSeverity" "NonConformitySeverity";

UPDATE "farm_audit_checklist_items"
SET "ncSeverity" = CASE
    WHEN "response" = 'FAIL' AND "isCritical" = TRUE THEN 'CRITICAL'::"NonConformitySeverity"
    WHEN "response" = 'FAIL' THEN 'MAJOR'::"NonConformitySeverity"
    ELSE NULL
END
WHERE "ncSeverity" IS NULL AND "response" = 'FAIL';

-- ── Batch lab COA ────────────────────────────────────────────────────────
ALTER TABLE "batch_lab_results"
    ADD COLUMN IF NOT EXISTS "iso17025AccreditationNo" TEXT,
    ADD COLUMN IF NOT EXISTS "coaExpiresAt" TIMESTAMP(3);

UPDATE "batch_lab_results"
SET "coaExpiresAt" = "reportedAt" + INTERVAL '1 year'
WHERE "reportedAt" IS NOT NULL AND "coaExpiresAt" IS NULL;

CREATE INDEX IF NOT EXISTS "batch_lab_results_harvestBatchId_reportedAt_idx"
    ON "batch_lab_results" ("harvestBatchId", "reportedAt");
CREATE INDEX IF NOT EXISTS "batch_lab_results_coaExpiresAt_idx"
    ON "batch_lab_results" ("coaExpiresAt");

-- ── AuditLog timestamps ──────────────────────────────────────────────────
ALTER TABLE "audit_logs"
    ADD COLUMN IF NOT EXISTS "eventOccurredAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    ADD COLUMN IF NOT EXISTS "isBackdated" BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE "audit_logs"
SET "eventOccurredAt" = "timestamp",
    "recordedAt" = COALESCE("recordedAt", "timestamp")
WHERE "eventOccurredAt" IS NULL;

CREATE INDEX IF NOT EXISTS "audit_logs_organizationId_recordedAt_idx"
    ON "audit_logs" ("organizationId", "recordedAt" DESC);
CREATE INDEX IF NOT EXISTS "audit_logs_isBackdated_recordedAt_idx"
    ON "audit_logs" ("isBackdated", "recordedAt" DESC);

-- ── Application composite indexes ────────────────────────────────────────
CREATE INDEX IF NOT EXISTS "applications_organizationId_status_idx"
    ON "applications" ("organizationId", "status");
CREATE INDEX IF NOT EXISTS "applications_status_updatedAt_idx"
    ON "applications" ("status", "updatedAt" DESC);

-- ── Append-only audit_logs (same pattern as user_consent_events) ──────────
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

-- Deactivate out-of-contract US FDA standard if a row still exists.
UPDATE "certification_standards"
SET "isActive" = FALSE
WHERE "code" = 'FDA';
