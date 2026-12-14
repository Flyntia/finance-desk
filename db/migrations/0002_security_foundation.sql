-- Finance Desk 0.2: security foundation.
-- Review and test with a qualified security/database engineer before production.
-- Apply after db/schema.sql on a fresh development database.

ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_subject TEXT UNIQUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE organizations ADD COLUMN IF NOT EXISTS data_region TEXT NOT NULL DEFAULT 'eu';
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS retention_policy TEXT NOT NULL DEFAULT 'review_required';

ALTER TABLE documents ADD COLUMN IF NOT EXISTS mime_type TEXT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS malware_scan_status TEXT NOT NULL DEFAULT 'pending'
  CHECK (malware_scan_status IN ('pending','clean','infected','error'));
ALTER TABLE documents ADD COLUMN IF NOT EXISTS extracted_text_status TEXT NOT NULL DEFAULT 'not_started'
  CHECK (extracted_text_status IN ('not_started','queued','completed','failed'));
ALTER TABLE documents ADD COLUMN IF NOT EXISTS source_published_at DATE;
ALTER TABLE documents ADD COLUMN IF NOT EXISTS supersedes_document_id UUID REFERENCES documents(id);
ALTER TABLE documents ADD COLUMN IF NOT EXISTS checksum_algorithm TEXT NOT NULL DEFAULT 'SHA-256';

CREATE TABLE IF NOT EXISTS document_extractions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  page_number INTEGER,
  section_name TEXT,
  extracted_content TEXT NOT NULL,
  extraction_method TEXT NOT NULL,
  confidence NUMERIC(5,4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_facts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  fact_key TEXT NOT NULL,
  fact_value JSONB NOT NULL,
  source_document_id UUID REFERENCES documents(id),
  source_page INTEGER,
  verified_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (verified_status IN ('unverified','machine_extracted','human_verified','disputed','superseded')),
  valid_from DATE,
  valid_to DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ingestion_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
  job_type TEXT NOT NULL,
  source_name TEXT,
  source_url TEXT,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','running','succeeded','failed','needs_review')),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  error_summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id),
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  purpose TEXT NOT NULL,
  source_document_ids UUID[] NOT NULL DEFAULT '{}',
  personal_data_included BOOLEAN NOT NULL DEFAULT FALSE,
  approval_reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS document_extractions_doc_idx ON document_extractions(document_id);
CREATE INDEX IF NOT EXISTS product_facts_product_idx ON product_facts(product_id);
CREATE INDEX IF NOT EXISTS ingestion_jobs_status_idx ON ingestion_jobs(status, created_at);
CREATE INDEX IF NOT EXISTS ai_activity_org_time_idx ON ai_activity(organization_id, created_at DESC);

-- Tenant context is set by trusted backend code after authenticating the user
-- and resolving an active membership. Never accept this value from browser input.
CREATE OR REPLACE FUNCTION app_current_org_id()
RETURNS UUID
LANGUAGE SQL STABLE
AS $$
  SELECT NULLIF(current_setting('app.organization_id', true), '')::UUID
$$;

-- Enable RLS on all tenant-owned data.
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE document_extractions ENABLE ROW LEVEL SECURITY;
ALTER TABLE product_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingestion_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_activity ENABLE ROW LEVEL SECURITY;

ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
ALTER TABLE clients FORCE ROW LEVEL SECURITY;
ALTER TABLE documents FORCE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
ALTER TABLE document_extractions FORCE ROW LEVEL SECURITY;
ALTER TABLE product_facts FORCE ROW LEVEL SECURITY;
ALTER TABLE ingestion_jobs FORCE ROW LEVEL SECURITY;
ALTER TABLE ai_activity FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS membership_org_isolation ON memberships;
CREATE POLICY membership_org_isolation ON memberships
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

DROP POLICY IF EXISTS clients_org_isolation ON clients;
CREATE POLICY clients_org_isolation ON clients
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

DROP POLICY IF EXISTS documents_org_isolation ON documents;
CREATE POLICY documents_org_isolation ON documents
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

DROP POLICY IF EXISTS audit_org_isolation ON audit_events;
CREATE POLICY audit_org_isolation ON audit_events
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

DROP POLICY IF EXISTS extractions_org_isolation ON document_extractions;
CREATE POLICY extractions_org_isolation ON document_extractions
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

DROP POLICY IF EXISTS product_facts_org_isolation ON product_facts;
CREATE POLICY product_facts_org_isolation ON product_facts
  USING (organization_id IS NULL OR organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

DROP POLICY IF EXISTS ingestion_jobs_org_isolation ON ingestion_jobs;
CREATE POLICY ingestion_jobs_org_isolation ON ingestion_jobs
  USING (organization_id IS NULL OR organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

DROP POLICY IF EXISTS ai_activity_org_isolation ON ai_activity;
CREATE POLICY ai_activity_org_isolation ON ai_activity
  USING (organization_id = app_current_org_id())
  WITH CHECK (organization_id = app_current_org_id());

-- NOTE:
-- 1) The database connection used by the app must not be a superuser or BYPASSRLS role.
-- 2) Do not expose SQL credentials to the browser.
-- 3) Backend must begin a transaction, verify the authenticated subject's active
--    membership, set LOCAL app.organization_id from that verified membership,
--    and execute tenant queries in that same transaction.
-- 4) Add role-specific write policies/permissions before enabling team use.
-- 5) Run cross-tenant penetration tests; RLS is not a substitute for application authorization.
