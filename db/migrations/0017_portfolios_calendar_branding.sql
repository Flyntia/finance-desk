-- Finance Desk 1.2 (M8): portfolio snapshots, appointments, firm logo, new report kinds.
-- Portfolios are imported snapshots (a file at a date): never edited, only replaced by a new import or deleted.

CREATE TABLE IF NOT EXISTS portfolios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 200),
  as_of DATE NOT NULL,
  source_filename TEXT CHECK (source_filename IS NULL OR length(source_filename) <= 255),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS portfolios_client_idx ON portfolios(client_id, as_of DESC);

CREATE TABLE IF NOT EXISTS portfolio_holdings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  portfolio_id UUID NOT NULL REFERENCES portfolios(id) ON DELETE CASCADE,
  line INTEGER NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  isin TEXT CHECK (isin IS NULL OR isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  asset_class TEXT CHECK (asset_class IS NULL OR asset_class IN ('equity','bond','balanced','money_market','real_estate','commodity','insurance','cash','other')),
  currency TEXT CHECK (currency IS NULL OR currency ~ '^[A-Z]{3}$'),
  market_value NUMERIC(16,2) NOT NULL CHECK (market_value >= 0),
  maturity DATE
);
CREATE INDEX IF NOT EXISTS portfolio_holdings_portfolio_idx ON portfolio_holdings(portfolio_id, line);

ALTER TABLE portfolios ENABLE ROW LEVEL SECURITY;
ALTER TABLE portfolios FORCE ROW LEVEL SECURITY;
ALTER TABLE portfolio_holdings ENABLE ROW LEVEL SECURITY;
ALTER TABLE portfolio_holdings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS portfolios_read ON portfolios;
CREATE POLICY portfolios_read ON portfolios FOR SELECT
  USING (organization_id = app_current_org_id() AND app_current_role() IS NOT NULL AND app_can_read_client(client_id));
DROP POLICY IF EXISTS portfolios_insert ON portfolios;
CREATE POLICY portfolios_insert ON portfolios FOR INSERT
  WITH CHECK (organization_id = app_current_org_id() AND created_by = app_current_user_id()
              AND app_has_role('owner','admin','advisor') AND app_can_write_client(client_id));
DROP POLICY IF EXISTS portfolios_delete ON portfolios;
CREATE POLICY portfolios_delete ON portfolios FOR DELETE
  USING (organization_id = app_current_org_id() AND app_has_role('owner','admin','advisor') AND app_can_write_client(client_id));
GRANT SELECT, INSERT, DELETE ON portfolios TO finance_desk_app;

DROP POLICY IF EXISTS portfolio_holdings_read ON portfolio_holdings;
CREATE POLICY portfolio_holdings_read ON portfolio_holdings FOR SELECT
  USING (organization_id = app_current_org_id() AND EXISTS (SELECT 1 FROM portfolios p WHERE p.id = portfolio_id));
DROP POLICY IF EXISTS portfolio_holdings_insert ON portfolio_holdings;
CREATE POLICY portfolio_holdings_insert ON portfolio_holdings FOR INSERT
  WITH CHECK (organization_id = app_current_org_id() AND app_has_role('owner','admin','advisor')
              AND EXISTS (SELECT 1 FROM portfolios p WHERE p.id = portfolio_id AND p.created_by = app_current_user_id()
                          AND p.created_at > now() - interval '10 minutes' AND app_can_write_client(p.client_id)));
GRANT SELECT, INSERT ON portfolio_holdings TO finance_desk_app;

CREATE OR REPLACE FUNCTION app_audit_portfolio()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE r portfolios%ROWTYPE;
BEGIN
  r := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
    VALUES (r.organization_id, app_current_user_id(), CASE WHEN TG_OP = 'DELETE' THEN 'portfolio.deleted' ELSE 'portfolio.imported' END,
            'client', r.client_id, jsonb_build_object('portfolio', r.id, 'as_of', r.as_of, 'file', r.source_filename));
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS portfolios_audit ON portfolios;
CREATE TRIGGER portfolios_audit AFTER INSERT OR DELETE ON portfolios FOR EACH ROW EXECUTE FUNCTION app_audit_portfolio();

-- Appointments: of a user, optionally with a client.
CREATE TABLE IF NOT EXISTS appointments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  owner_user_id UUID NOT NULL REFERENCES users(id),
  client_id UUID REFERENCES clients(id) ON DELETE CASCADE,
  title TEXT NOT NULL CHECK (length(title) BETWEEN 2 AND 200),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  location TEXT CHECK (location IS NULL OR length(location) <= 200),
  notes TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','done','cancelled')),
  created_by UUID NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at AND ends_at <= starts_at + interval '24 hours')
);
CREATE INDEX IF NOT EXISTS appointments_time_idx ON appointments(organization_id, starts_at);
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS appointments_read ON appointments;
CREATE POLICY appointments_read ON appointments FOR SELECT
  USING (organization_id = app_current_org_id() AND app_current_role() IS NOT NULL
         AND (owner_user_id = app_current_user_id() OR app_has_role('owner','admin') OR (client_id IS NOT NULL AND app_can_read_client(client_id))));
DROP POLICY IF EXISTS appointments_write ON appointments;
CREATE POLICY appointments_write ON appointments FOR ALL
  USING (organization_id = app_current_org_id() AND NOT app_has_role('viewer') AND app_current_role() IS NOT NULL
         AND (owner_user_id = app_current_user_id() OR app_has_role('owner','admin'))
         AND (client_id IS NULL OR app_can_write_client(client_id)))
  WITH CHECK (organization_id = app_current_org_id() AND NOT app_has_role('viewer') AND app_current_role() IS NOT NULL
         AND (owner_user_id = app_current_user_id() OR app_has_role('owner','admin'))
         AND (client_id IS NULL OR app_can_write_client(client_id)));
GRANT SELECT, INSERT, UPDATE, DELETE ON appointments TO finance_desk_app;

CREATE OR REPLACE FUNCTION app_guard_appointment()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF current_user = 'finance_desk_app' THEN
    IF TG_OP = 'INSERT' THEN NEW.created_by := app_current_user_id(); NEW.created_at := now();
    ELSIF NEW.created_by <> OLD.created_by OR NEW.organization_id <> OLD.organization_id THEN RAISE EXCEPTION 'appointment identity cannot change';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.user_id = NEW.owner_user_id AND m.organization_id = NEW.organization_id AND u.is_active) THEN
    RAISE EXCEPTION 'appointment owner must be an active member';
  END IF;
  IF NEW.client_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.id = NEW.client_id AND c.organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'client must belong to the same organization';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS appointments_guard ON appointments;
CREATE TRIGGER appointments_guard BEFORE INSERT OR UPDATE ON appointments FOR EACH ROW EXECUTE FUNCTION app_guard_appointment();

-- Firm logo for PDFs: stored by content hash; changed only by owner/admin through this function.
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo_storage_key TEXT;
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo_mime TEXT CHECK (logo_mime IS NULL OR logo_mime IN ('image/png','image/jpeg'));
CREATE OR REPLACE FUNCTION app_set_org_logo(p_key TEXT, p_mime TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT app_has_role('owner','admin') THEN RAISE EXCEPTION 'only owner or admin can change the logo'; END IF;
  IF p_key IS NOT NULL AND p_key !~ ('^' || app_current_org_id()::text || '/[0-9a-f]{64}\.(png|jpg)$') THEN RAISE EXCEPTION 'invalid logo key'; END IF;
  UPDATE organizations SET logo_storage_key = p_key, logo_mime = CASE WHEN p_key IS NULL THEN NULL ELSE p_mime END WHERE id = app_current_org_id();
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
    VALUES (app_current_org_id(), app_current_user_id(), 'organization.logo_changed', 'organization', app_current_org_id(), jsonb_build_object('key', p_key));
END $$;
REVOKE EXECUTE ON FUNCTION app_set_org_logo(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_set_org_logo(TEXT, TEXT) TO finance_desk_app;

-- New report kinds: portfolio, pension, appointment dossier.
ALTER TABLE generated_reports DROP CONSTRAINT IF EXISTS generated_reports_kind_check;
ALTER TABLE generated_reports ADD CONSTRAINT generated_reports_kind_check
  CHECK (kind IN ('proposal','comparison','product_sheet','portfolio','pension','appointment_dossier'));
ALTER TABLE generated_reports ADD CONSTRAINT generated_reports_client_kinds_check
  CHECK (kind NOT IN ('portfolio','pension','appointment_dossier') OR client_id IS NOT NULL);

REVOKE EXECUTE ON FUNCTION app_audit_portfolio(), app_guard_appointment() FROM PUBLIC;
