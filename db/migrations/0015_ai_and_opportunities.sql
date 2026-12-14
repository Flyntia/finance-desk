-- Finance Desk 1.1 (M7): AI assistant settings and log, opportunity workflow.
-- AI: off by default; only owner/admin switch it on and set a monthly budget. Every call is logged (provider, model,
-- purpose, sources, personal data flag, tokens, cost) in an append-only log. Product documents only: no client data.
-- Opportunities: deterministic matches with reasons and missing data; never a suitability assessment.

CREATE TABLE IF NOT EXISTS ai_settings (
  organization_id UUID PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  monthly_budget_usd NUMERIC(10,2) NOT NULL DEFAULT 10 CHECK (monthly_budget_usd >= 0 AND monthly_budget_usd <= 10000),
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE ai_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_settings_read ON ai_settings;
CREATE POLICY ai_settings_read ON ai_settings FOR SELECT USING (organization_id = app_current_org_id() AND app_current_role() IS NOT NULL);
DROP POLICY IF EXISTS ai_settings_write ON ai_settings;
CREATE POLICY ai_settings_write ON ai_settings FOR ALL
  USING (organization_id = app_current_org_id() AND app_has_role('owner','admin'))
  WITH CHECK (organization_id = app_current_org_id() AND app_has_role('owner','admin'));
GRANT SELECT, INSERT, UPDATE ON ai_settings TO finance_desk_app;

CREATE OR REPLACE FUNCTION app_audit_ai_settings()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.updated_by := app_current_user_id();
  NEW.updated_at := now();
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
    VALUES (NEW.organization_id, app_current_user_id(), 'ai.settings_changed', 'organization', NEW.organization_id,
            jsonb_build_object('enabled', NEW.enabled, 'monthly_budget_usd', NEW.monthly_budget_usd));
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ai_settings_audit ON ai_settings;
CREATE TRIGGER ai_settings_audit BEFORE INSERT OR UPDATE ON ai_settings FOR EACH ROW EXECUTE FUNCTION app_audit_ai_settings();

-- AI log: what was asked, what was answered, which sources, tokens and cost. Append-only.
ALTER TABLE ai_activity ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'answered'
  CHECK (status IN ('answered','refused','blocked_budget','blocked_personal_data','blocked_disabled','error'));
ALTER TABLE ai_activity ADD COLUMN IF NOT EXISTS question TEXT CHECK (question IS NULL OR length(question) <= 2000);
ALTER TABLE ai_activity ADD COLUMN IF NOT EXISTS answer TEXT;
ALTER TABLE ai_activity ADD COLUMN IF NOT EXISTS citations JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE ai_activity ADD COLUMN IF NOT EXISTS input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0);
ALTER TABLE ai_activity ADD COLUMN IF NOT EXISTS output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0);
ALTER TABLE ai_activity ADD COLUMN IF NOT EXISTS cost_usd NUMERIC(12,6) NOT NULL DEFAULT 0 CHECK (cost_usd >= 0);
REVOKE UPDATE, DELETE, TRUNCATE ON ai_activity FROM finance_desk_app;
GRANT SELECT, INSERT ON ai_activity TO finance_desk_app;

CREATE OR REPLACE FUNCTION app_sign_ai_activity()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF current_user = 'finance_desk_app' THEN
    NEW.actor_user_id := app_current_user_id();
    NEW.created_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ai_activity_sign ON ai_activity;
CREATE TRIGGER ai_activity_sign BEFORE INSERT ON ai_activity FOR EACH ROW EXECUTE FUNCTION app_sign_ai_activity();

-- Spend of the current organization in the current calendar month (UTC), for the budget check.
CREATE OR REPLACE FUNCTION app_ai_month_spend()
RETURNS NUMERIC LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(sum(cost_usd), 0) FROM ai_activity
   WHERE organization_id = app_current_org_id() AND app_current_role() IS NOT NULL
     AND created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
$$;
REVOKE EXECUTE ON FUNCTION app_ai_month_spend() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_ai_month_spend() TO finance_desk_app;

-- Opportunities: one per product, created by owner/admin/analyst/advisor from the deterministic rules.
DROP POLICY IF EXISTS product_opportunities_writers ON product_opportunities;
CREATE POLICY product_opportunities_writers ON product_opportunities AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_has_role('owner','admin','analyst','advisor'));
CREATE UNIQUE INDEX IF NOT EXISTS product_opportunities_product_uidx ON product_opportunities(organization_id, product_id);
CREATE UNIQUE INDEX IF NOT EXISTS opportunity_matches_pair_uidx ON opportunity_client_matches(opportunity_id, client_id);

-- Matches: Finance Desk never records a suitability outcome, and the reviewer is whoever changes the status.
CREATE OR REPLACE FUNCTION app_guard_opportunity_match()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.suitability_assessment_status IN ('completed','not_suitable') THEN
    RAISE EXCEPTION 'Finance Desk does not record suitability assessments';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM product_opportunities o WHERE o.id = NEW.opportunity_id AND o.organization_id = NEW.organization_id)
     OR NOT EXISTS (SELECT 1 FROM clients c WHERE c.id = NEW.client_id AND c.organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'opportunity and client must belong to the same organization';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.opportunity_id <> OLD.opportunity_id OR NEW.client_id <> OLD.client_id THEN RAISE EXCEPTION 'match identity cannot change'; END IF;
    IF NEW.workflow_status IS DISTINCT FROM OLD.workflow_status THEN
      NEW.reviewed_by := app_current_user_id();
      NEW.reviewed_at := now();
      INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
        VALUES (NEW.organization_id, app_current_user_id(), 'opportunity.status_changed', 'client', NEW.client_id,
                jsonb_build_object('opportunity', NEW.opportunity_id, 'from', OLD.workflow_status, 'to', NEW.workflow_status));
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS opportunity_matches_guard ON opportunity_client_matches;
CREATE TRIGGER opportunity_matches_guard BEFORE INSERT OR UPDATE ON opportunity_client_matches
  FOR EACH ROW EXECUTE FUNCTION app_guard_opportunity_match();

REVOKE EXECUTE ON FUNCTION app_audit_ai_settings(), app_sign_ai_activity(), app_guard_opportunity_match() FROM PUBLIC;
