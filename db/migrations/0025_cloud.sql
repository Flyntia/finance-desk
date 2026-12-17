-- Online deployment (Vercel + Supabase). Files are kept inside the database (no separate storage service or key),
-- shared status (market data, last automatic update) in a small table, and the app tables kept away from Supabase's
-- public Data API, which the browser key could otherwise reach.
CREATE TABLE IF NOT EXISTS stored_files (
  key TEXT PRIMARY KEY CHECK (key ~ '^[0-9a-f-]{36}/[0-9a-f]{64}\.(pdf|png|jpg)$'),
  bytes BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE stored_files ENABLE ROW LEVEL SECURITY; ALTER TABLE stored_files FORCE ROW LEVEL SECURITY;
REVOKE ALL ON stored_files FROM finance_desk_app; -- read and written only by the server, as owner of the database

CREATE TABLE IF NOT EXISTS app_status (
  key TEXT PRIMARY KEY CHECK (key IN ('markets', 'sync')),
  data JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE app_status ENABLE ROW LEVEL SECURITY; ALTER TABLE app_status FORCE ROW LEVEL SECURITY;
REVOKE ALL ON app_status FROM finance_desk_app;
GRANT SELECT ON app_status TO finance_desk_app;
CREATE POLICY app_status_read ON app_status FOR SELECT TO finance_desk_app USING (TRUE);

DO $$
BEGIN
  -- The connecting user must be able to switch to the restricted application role (PostgreSQL 16+ does not grant it
  -- automatically to the role's creator).
  IF NOT pg_has_role(current_user, 'finance_desk_app', 'USAGE') AND NOT (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    EXECUTE format('GRANT finance_desk_app TO %I', current_user);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon, authenticated';
    EXECUTE 'ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated';
  END IF;
END $$;
