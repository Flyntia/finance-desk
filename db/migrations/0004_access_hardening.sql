-- Finance Desk 0.4 (M0): access hardening.
-- Fixes gaps found in 0001-0003 (see docs/IMPLEMENTATION_PLAN.md §3.2):
--   * advisors could read every client of the organization (no assignment model);
--   * no per-role write restrictions (a viewer could write);
--   * memberships/organizations/users/products had no usable RLS;
--   * audit_events was not append-only;
--   * birthday month/day accepted impossible dates (e.g. 31 February).
--
-- Identity contract: trusted backend code authenticates the user, then inside ONE transaction runs
--   SELECT set_config('app.user_id', <verified user uuid>, true);
--   SELECT set_config('app.organization_id', <org uuid requested>, true);
--   SET LOCAL ROLE finance_desk_app;
-- Membership is NOT taken from the browser: app_current_role() derives it from the memberships table.
-- If the user is not an active member of that organization, every tenant table returns zero rows.

-- 1. Application role: no superuser, no BYPASSRLS. Deployment creates a LOGIN role and grants this to it.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'finance_desk_app') THEN
    CREATE ROLE finance_desk_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
  END IF;
END $$;

-- 2. Identity helpers.
CREATE OR REPLACE FUNCTION app_current_user_id()
RETURNS UUID LANGUAGE SQL STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::UUID
$$;

-- Role of the current user in the current organization, NULL if not an active member.
-- SECURITY DEFINER so it can read memberships without recursing into memberships' own policy.
CREATE OR REPLACE FUNCTION app_current_role()
RETURNS TEXT LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.role
  FROM memberships m
  JOIN users u ON u.id = m.user_id
  WHERE m.organization_id = app_current_org_id()
    AND m.user_id = app_current_user_id()
    AND u.is_active
$$;

CREATE OR REPLACE FUNCTION app_has_role(VARIADIC roles TEXT[])
RETURNS BOOLEAN LANGUAGE SQL STABLE AS $$
  SELECT COALESCE(app_current_role() = ANY(roles), FALSE)
$$;

-- Organizations the authenticated user belongs to (used by the backend to validate the org switch).
CREATE OR REPLACE FUNCTION app_user_organizations()
RETURNS TABLE (organization_id UUID, role TEXT)
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT m.organization_id, m.role
  FROM memberships m JOIN users u ON u.id = m.user_id
  WHERE m.user_id = app_current_user_id() AND u.is_active
$$;

-- 3. Client assignments: who may see which client.
CREATE TABLE IF NOT EXISTS client_assignments (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  access_level TEXT NOT NULL DEFAULT 'primary' CHECK (access_level IN ('primary','collaborator','read_only')),
  assigned_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, user_id)
);
CREATE INDEX IF NOT EXISTS client_assignments_user_idx ON client_assignments(organization_id, user_id);

-- owner/admin see every client of the organization; everyone else only assigned clients.
CREATE OR REPLACE FUNCTION app_can_read_client(p_client_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN p_client_id IS NULL THEN TRUE
    WHEN app_current_role() IS NULL THEN FALSE
    WHEN app_current_role() IN ('owner','admin') THEN
      EXISTS (SELECT 1 FROM clients c WHERE c.id = p_client_id AND c.organization_id = app_current_org_id())
    ELSE EXISTS (
      SELECT 1 FROM client_assignments a
      WHERE a.client_id = p_client_id AND a.user_id = app_current_user_id()
        AND a.organization_id = app_current_org_id())
  END
$$;

CREATE OR REPLACE FUNCTION app_can_write_client(p_client_id UUID)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN p_client_id IS NULL THEN TRUE
    WHEN app_current_role() IN ('owner','admin') THEN app_can_read_client(p_client_id)
    WHEN app_current_role() = 'advisor' THEN EXISTS (
      SELECT 1 FROM client_assignments a
      WHERE a.client_id = p_client_id AND a.user_id = app_current_user_id()
        AND a.organization_id = app_current_org_id()
        AND a.access_level IN ('primary','collaborator'))
    ELSE FALSE
  END
$$;

-- 4. Birthday validation (2000 is a leap year, so 29 February is allowed).
CREATE OR REPLACE FUNCTION app_valid_month_day(m SMALLINT, d SMALLINT)
RETURNS BOOLEAN LANGUAGE SQL IMMUTABLE AS $$
  SELECT m IS NULL OR d IS NULL OR d <= CASE WHEN m = 2 THEN 29 WHEN m IN (4,6,9,11) THEN 30 ELSE 31 END
$$;
ALTER TABLE client_preferences DROP CONSTRAINT IF EXISTS client_preferences_birthday_valid;
ALTER TABLE client_preferences ADD CONSTRAINT client_preferences_birthday_valid
  CHECK (app_valid_month_day(birthday_month, birthday_day)
         AND ((birthday_month IS NULL) = (birthday_day IS NULL)));

-- 5. Audit log: append-only for everyone, including the table owner.
CREATE OR REPLACE FUNCTION app_reject_audit_change()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END $$;
DROP TRIGGER IF EXISTS audit_events_append_only ON audit_events;
CREATE TRIGGER audit_events_append_only BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION app_reject_audit_change();

-- 6. Identity tables.
-- memberships, client_assignments: RLS enabled but not FORCED, so the SECURITY DEFINER helpers
-- (owned by the migration role) can read them; the app role is never their owner.
-- The same applies to clients and users, which the helpers also read: FORCE only affects the table
-- owner (the migration role), and keeping it would make the helpers recurse into their own policies
-- on hosts where the owner is not a superuser (e.g. Supabase). The app role is still fully subject to RLS.
ALTER TABLE memberships NO FORCE ROW LEVEL SECURITY;
ALTER TABLE clients NO FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS membership_org_isolation ON memberships;
DROP POLICY IF EXISTS memberships_read ON memberships;
CREATE POLICY memberships_read ON memberships FOR SELECT
  USING (user_id = app_current_user_id()
         OR (organization_id = app_current_org_id() AND app_current_role() IS NOT NULL));
DROP POLICY IF EXISTS memberships_manage ON memberships;
CREATE POLICY memberships_manage ON memberships FOR ALL
  USING (organization_id = app_current_org_id() AND app_has_role('owner','admin'))
  WITH CHECK (organization_id = app_current_org_id()
              AND (app_has_role('owner') OR (app_has_role('admin') AND role <> 'owner')));

ALTER TABLE client_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS client_assignments_read ON client_assignments;
CREATE POLICY client_assignments_read ON client_assignments FOR SELECT
  USING (organization_id = app_current_org_id()
         AND (user_id = app_current_user_id() OR app_has_role('owner','admin')));
DROP POLICY IF EXISTS client_assignments_manage ON client_assignments;
CREATE POLICY client_assignments_manage ON client_assignments FOR ALL
  USING (organization_id = app_current_org_id() AND app_has_role('owner','admin'))
  WITH CHECK (organization_id = app_current_org_id() AND app_has_role('owner','admin'));

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS organizations_read ON organizations;
CREATE POLICY organizations_read ON organizations FOR SELECT
  USING (id IN (SELECT organization_id FROM app_user_organizations()));
DROP POLICY IF EXISTS organizations_update ON organizations;
CREATE POLICY organizations_update ON organizations FOR UPDATE
  USING (id = app_current_org_id() AND app_has_role('owner'))
  WITH CHECK (id = app_current_org_id());

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
-- users: RLS not forced (see note above).
DROP POLICY IF EXISTS users_read ON users;
CREATE POLICY users_read ON users FOR SELECT
  USING (id = app_current_user_id()
         OR (app_current_role() IS NOT NULL
             AND id IN (SELECT user_id FROM memberships WHERE organization_id = app_current_org_id())));
DROP POLICY IF EXISTS users_update_self ON users;
CREATE POLICY users_update_self ON users FOR UPDATE
  USING (id = app_current_user_id()) WITH CHECK (id = app_current_user_id());

-- 7. Products: organization catalogue (decision D-05, option b). Global rows (organization_id NULL)
-- are readable by members but writable only by a maintenance role, never by the app role.
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS products_read ON products;
CREATE POLICY products_read ON products FOR SELECT
  USING (app_current_role() IS NOT NULL
         AND (organization_id IS NULL OR organization_id = app_current_org_id()));
DROP POLICY IF EXISTS products_write ON products;
CREATE POLICY products_write ON products FOR ALL
  USING (organization_id = app_current_org_id() AND app_has_role('owner','admin','analyst'))
  WITH CHECK (organization_id = app_current_org_id() AND app_has_role('owner','admin','analyst'));

-- 8. Restrictive policies on every tenant table (ANDed with the existing org-isolation policies):
--    a) the caller must be an active member of the current organization;
--    b) viewers are read-only.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'clients','documents','audit_events','document_extractions','product_facts','ingestion_jobs',
    'ai_activity','client_preferences','client_segments','client_segment_members','client_tasks',
    'client_interactions','communication_templates','communication_events','product_opportunities',
    'opportunity_client_matches'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_member_required', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR ALL USING (app_current_role() IS NOT NULL) WITH CHECK (app_current_role() IS NOT NULL)', t || '_member_required', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_viewer_no_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR INSERT WITH CHECK (NOT app_has_role(''viewer''))', t || '_viewer_no_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_viewer_no_update', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR UPDATE USING (NOT app_has_role(''viewer''))', t || '_viewer_no_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_viewer_no_delete', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR DELETE USING (NOT app_has_role(''viewer''))', t || '_viewer_no_delete', t);
  END LOOP;
END $$;

-- 9. Client-scoped data: readable only if the client is readable, writable only if writable.
DROP POLICY IF EXISTS clients_assignment_read ON clients;
CREATE POLICY clients_assignment_read ON clients AS RESTRICTIVE FOR SELECT USING (app_can_read_client(id));
DROP POLICY IF EXISTS clients_assignment_update ON clients;
CREATE POLICY clients_assignment_update ON clients AS RESTRICTIVE FOR UPDATE
  USING (app_can_write_client(id)) WITH CHECK (app_can_write_client(id));
DROP POLICY IF EXISTS clients_insert_roles ON clients;
CREATE POLICY clients_insert_roles ON clients AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_has_role('owner','admin','advisor'));
DROP POLICY IF EXISTS clients_delete_roles ON clients;
CREATE POLICY clients_delete_roles ON clients AS RESTRICTIVE FOR DELETE USING (app_has_role('owner','admin'));

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'documents','client_preferences','client_segment_members','client_tasks','client_interactions',
    'communication_events','opportunity_client_matches'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_client_read', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR SELECT USING (app_can_read_client(client_id))', t || '_client_read', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_client_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR INSERT WITH CHECK (app_can_write_client(client_id))', t || '_client_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_client_update', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR UPDATE USING (app_can_write_client(client_id)) WITH CHECK (app_can_write_client(client_id))', t || '_client_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_client_delete', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR DELETE USING (app_can_write_client(client_id))', t || '_client_delete', t);
  END LOOP;
END $$;

-- 10. Privileges for the application role. No UPDATE/DELETE on the audit log.
GRANT USAGE ON SCHEMA public TO finance_desk_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO finance_desk_app;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM finance_desk_app;
REVOKE INSERT, DELETE ON organizations FROM finance_desk_app;
REVOKE INSERT, DELETE ON users FROM finance_desk_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO finance_desk_app;
