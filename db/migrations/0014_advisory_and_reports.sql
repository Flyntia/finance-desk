-- Finance Desk 1.0 (M6): guided advisory sessions linked to a client, and generated PDF reports.
-- An advisory session records what the advisor entered and discussed; it is NOT a suitability assessment.
-- Once finalized, a session is frozen (inputs, verified facts with sources, assumptions, results) and cannot change.
-- Generated reports are append-only: each keeps the frozen content, template version and the PDF's SHA-256.

CREATE TABLE IF NOT EXISTS advisory_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  advisor_user_id UUID NOT NULL REFERENCES users(id),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 2 AND 200),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','finalized')),
  inputs JSONB NOT NULL DEFAULT '{}'::jsonb,
  product_ids UUID[] NOT NULL DEFAULT '{}' CHECK (cardinality(product_ids) <= 4),
  notes TEXT CHECK (notes IS NULL OR length(notes) <= 5000),
  snapshot JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finalized_at TIMESTAMPTZ,
  CHECK ((status = 'finalized') = (snapshot IS NOT NULL AND finalized_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS advisory_sessions_client_idx ON advisory_sessions(client_id, created_at DESC);

CREATE TABLE IF NOT EXISTS generated_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id UUID REFERENCES clients(id) ON DELETE CASCADE,
  session_id UUID REFERENCES advisory_sessions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('proposal','comparison','product_sheet')),
  audience TEXT NOT NULL CHECK (audience IN ('client','internal')),
  template_version TEXT NOT NULL,
  title TEXT NOT NULL,
  content JSONB NOT NULL,
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kind <> 'proposal' OR (session_id IS NOT NULL AND client_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS generated_reports_client_idx ON generated_reports(client_id, created_at DESC);

ALTER TABLE advisory_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE advisory_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE generated_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE generated_reports FORCE ROW LEVEL SECURITY;

-- Sessions: same firm; read if the client is readable, write if writable; viewers never write.
DROP POLICY IF EXISTS advisory_sessions_read ON advisory_sessions;
CREATE POLICY advisory_sessions_read ON advisory_sessions FOR SELECT
  USING (organization_id = app_current_org_id() AND app_current_role() IS NOT NULL AND app_can_read_client(client_id));
DROP POLICY IF EXISTS advisory_sessions_insert ON advisory_sessions;
CREATE POLICY advisory_sessions_insert ON advisory_sessions FOR INSERT
  WITH CHECK (organization_id = app_current_org_id() AND app_has_role('owner','admin','advisor') AND app_can_write_client(client_id));
DROP POLICY IF EXISTS advisory_sessions_update ON advisory_sessions;
CREATE POLICY advisory_sessions_update ON advisory_sessions FOR UPDATE
  USING (organization_id = app_current_org_id() AND app_has_role('owner','admin','advisor') AND app_can_write_client(client_id))
  WITH CHECK (organization_id = app_current_org_id() AND app_can_write_client(client_id));
DROP POLICY IF EXISTS advisory_sessions_delete ON advisory_sessions;
CREATE POLICY advisory_sessions_delete ON advisory_sessions FOR DELETE
  USING (organization_id = app_current_org_id() AND status = 'draft' AND app_has_role('owner','admin','advisor') AND app_can_write_client(client_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON advisory_sessions TO finance_desk_app;

-- Reports: read if the client (when any) is readable; created by the caller; never updated or deleted by the app.
DROP POLICY IF EXISTS generated_reports_read ON generated_reports;
CREATE POLICY generated_reports_read ON generated_reports FOR SELECT
  USING (organization_id = app_current_org_id() AND app_current_role() IS NOT NULL AND app_can_read_client(client_id));
DROP POLICY IF EXISTS generated_reports_insert ON generated_reports;
CREATE POLICY generated_reports_insert ON generated_reports FOR INSERT
  WITH CHECK (organization_id = app_current_org_id() AND created_by = app_current_user_id()
              AND NOT app_has_role('viewer') AND app_current_role() IS NOT NULL
              AND (client_id IS NULL OR app_can_write_client(client_id)));
REVOKE UPDATE, DELETE, TRUNCATE ON generated_reports FROM finance_desk_app;
GRANT SELECT, INSERT ON generated_reports TO finance_desk_app;

-- Session integrity: the advisor is the creator; client and firm never change; finalized sessions are frozen.
CREATE OR REPLACE FUNCTION app_guard_advisory_session()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN RAISE EXCEPTION 'a session starts as a draft'; END IF;
    IF current_user = 'finance_desk_app' THEN NEW.advisor_user_id := app_current_user_id(); END IF;
  ELSE
    IF OLD.status = 'finalized' THEN RAISE EXCEPTION 'a finalized session cannot change'; END IF;
    IF NEW.client_id <> OLD.client_id OR NEW.organization_id <> OLD.organization_id
       OR NEW.advisor_user_id <> OLD.advisor_user_id OR NEW.created_at <> OLD.created_at THEN
      RAISE EXCEPTION 'session identity cannot change';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM clients c WHERE c.id = NEW.client_id AND c.organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'the client must belong to the same organization';
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(NEW.product_ids) pid
              WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.id = pid AND p.organization_id = NEW.organization_id)) THEN
    RAISE EXCEPTION 'products must belong to the same organization';
  END IF;
  IF NEW.status = 'finalized' AND TG_OP = 'UPDATE' THEN
    NEW.finalized_at := now();
    INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
      VALUES (NEW.organization_id, app_current_user_id(), 'advisory.finalized', 'advisory_session', NEW.id,
              jsonb_build_object('client', NEW.client_id, 'products', to_jsonb(NEW.product_ids)));
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS advisory_sessions_guard ON advisory_sessions;
CREATE TRIGGER advisory_sessions_guard BEFORE INSERT OR UPDATE ON advisory_sessions
  FOR EACH ROW EXECUTE FUNCTION app_guard_advisory_session();

-- Reports: a proposal comes only from a finalized session of the same client; every report is audited.
CREATE OR REPLACE FUNCTION app_guard_report()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.session_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM advisory_sessions s WHERE s.id = NEW.session_id AND s.organization_id = NEW.organization_id
         AND s.client_id IS NOT DISTINCT FROM NEW.client_id AND s.status = 'finalized') THEN
    RAISE EXCEPTION 'a report needs a finalized session of the same client';
  END IF;
  IF NEW.client_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.id = NEW.client_id AND c.organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'the client must belong to the same organization';
  END IF;
  NEW.created_at := now();
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
    VALUES (NEW.organization_id, NEW.created_by, 'report.generated', 'report', NEW.id,
            jsonb_build_object('kind', NEW.kind, 'audience', NEW.audience, 'client', NEW.client_id,
                               'template', NEW.template_version, 'sha256', NEW.sha256));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS generated_reports_guard ON generated_reports;
CREATE TRIGGER generated_reports_guard BEFORE INSERT ON generated_reports
  FOR EACH ROW EXECUTE FUNCTION app_guard_report();

REVOKE EXECUTE ON FUNCTION app_guard_advisory_session(), app_guard_report() FROM PUBLIC;
