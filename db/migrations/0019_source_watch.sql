-- Public sources watched automatically (official Banca Generali pages and documents, press). Written only by the
-- server's scheduled sync (database owner); members of the firm read them.
CREATE TABLE IF NOT EXISTS source_watch (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  url TEXT NOT NULL CHECK (url ~ '^https://'),
  title TEXT NOT NULL,
  official BOOLEAN NOT NULL DEFAULT FALSE,
  product_ids UUID[] NOT NULL DEFAULT '{}',
  last_hash TEXT,
  last_text TEXT,
  last_status TEXT,
  last_checked_at TIMESTAMPTZ,
  last_changed_at TIMESTAMPTZ,
  changes INTEGER NOT NULL DEFAULT 0,
  UNIQUE (organization_id, url)
);
ALTER TABLE source_watch ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_watch FORCE ROW LEVEL SECURITY;
REVOKE ALL ON source_watch FROM finance_desk_app;
GRANT SELECT ON source_watch TO finance_desk_app;
CREATE POLICY source_watch_read ON source_watch FOR SELECT TO finance_desk_app USING (organization_id = app_current_org_id());
