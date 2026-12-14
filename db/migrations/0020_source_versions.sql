-- Product Radar: every version of a watched source is kept (never overwritten), so the firm can see what changed and
-- when. Written by the server's scheduled sync (database owner). Members read; owner/admin mark a change as reviewed.
CREATE TABLE IF NOT EXISTS source_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  watch_id UUID NOT NULL REFERENCES source_watch(id) ON DELETE CASCADE,
  hash TEXT NOT NULL,
  text TEXT,
  is_first BOOLEAN NOT NULL DEFAULT FALSE,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES users(id),
  UNIQUE (watch_id, hash, fetched_at)
);
CREATE INDEX IF NOT EXISTS source_versions_watch ON source_versions (watch_id, fetched_at DESC);
CREATE INDEX IF NOT EXISTS source_versions_org ON source_versions (organization_id, fetched_at DESC);
ALTER TABLE source_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE source_versions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON source_versions FROM finance_desk_app;
GRANT SELECT ON source_versions TO finance_desk_app;
GRANT UPDATE (reviewed_at, reviewed_by) ON source_versions TO finance_desk_app;
CREATE POLICY source_versions_read ON source_versions FOR SELECT TO finance_desk_app
  USING (organization_id = app_current_org_id());
CREATE POLICY source_versions_review ON source_versions FOR UPDATE TO finance_desk_app
  USING (organization_id = app_current_org_id() AND app_has_role('owner', 'admin'))
  WITH CHECK (organization_id = app_current_org_id() AND reviewed_by = app_current_user_id());

-- Baseline: the state already recorded becomes the first version of each source.
INSERT INTO source_versions (organization_id, watch_id, hash, text, is_first, fetched_at, reviewed_at)
SELECT organization_id, id, last_hash, last_text, TRUE, coalesce(last_checked_at, now()), coalesce(last_checked_at, now())
  FROM source_watch WHERE last_hash IS NOT NULL
ON CONFLICT DO NOTHING;
