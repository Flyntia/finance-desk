-- Fund price list: NAV per share of every share class at each closing date, read from the official annual and
-- semi-annual reports published by the management company. Written by the server's scheduled sync (database owner);
-- members only read. fund_reports records which reports were already read, so each is downloaded once.
CREATE TABLE IF NOT EXISTS fund_reports (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  classes INT NOT NULL,
  read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, url)
);
CREATE TABLE IF NOT EXISTS fund_navs (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  fund TEXT NOT NULL,
  share_class TEXT NOT NULL,
  isin TEXT,
  currency TEXT NOT NULL,
  accumulating BOOLEAN NOT NULL,
  nav_date DATE NOT NULL,
  nav NUMERIC(18, 6) NOT NULL CHECK (nav > 0),
  source_url TEXT NOT NULL,
  PRIMARY KEY (organization_id, fund, share_class, nav_date)
);
ALTER TABLE fund_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE fund_reports FORCE ROW LEVEL SECURITY;
ALTER TABLE fund_navs ENABLE ROW LEVEL SECURITY;
ALTER TABLE fund_navs FORCE ROW LEVEL SECURITY;
REVOKE ALL ON fund_reports FROM finance_desk_app;
REVOKE ALL ON fund_navs FROM finance_desk_app;
GRANT SELECT ON fund_reports TO finance_desk_app;
GRANT SELECT ON fund_navs TO finance_desk_app;
CREATE POLICY fund_reports_read ON fund_reports FOR SELECT TO finance_desk_app USING (organization_id = app_current_org_id());
CREATE POLICY fund_navs_read ON fund_navs FOR SELECT TO finance_desk_app USING (organization_id = app_current_org_id());
