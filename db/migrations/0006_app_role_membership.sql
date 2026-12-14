-- Finance Desk 0.4 (M0): let the migration/maintenance role switch into the application role.
-- Found on Supabase (PostgreSQL 17, non-superuser `postgres`): since PostgreSQL 16 the creator of a
-- role does not automatically get SET permission on it, so `SET LOCAL ROLE finance_desk_app` failed.
-- INHERIT FALSE: the migration role does not silently gain the app role's privileges; it can only
-- switch into it explicitly, which is what the backend and the tests do.
-- The backend LOGIN role (created at deployment, password kept in the secret manager) must receive
-- the same grant: GRANT finance_desk_app TO <backend_login_role> WITH INHERIT FALSE, SET TRUE;
DO $$
BEGIN
  EXECUTE format('GRANT finance_desk_app TO %I WITH INHERIT FALSE, SET TRUE', current_user);
END $$;
