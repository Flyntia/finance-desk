-- Contents imported from the legacy BG PRODOTTI app (owner authorization, DECISIONS D-25).
-- Read-only for the firm's members; written only by the import script (database owner), never by the app role.
CREATE TABLE IF NOT EXISTS legacy_knowledge (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('product','bank_area','pac_house','pac_asset','source','category')),
  key TEXT NOT NULL,
  title TEXT NOT NULL,
  product_id UUID REFERENCES products(id) ON DELETE CASCADE,
  content JSONB NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, kind, key)
);
ALTER TABLE legacy_knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE legacy_knowledge FORCE ROW LEVEL SECURITY;
REVOKE ALL ON legacy_knowledge FROM finance_desk_app;
GRANT SELECT ON legacy_knowledge TO finance_desk_app;
CREATE POLICY legacy_knowledge_read ON legacy_knowledge FOR SELECT TO finance_desk_app
  USING (organization_id = app_current_org_id());
