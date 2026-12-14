-- Finance Desk 0.4 (M0): pin search_path on every helper function (Supabase linter 0011).
-- Prevents a caller from shadowing objects used inside the functions via a crafted search_path.
ALTER FUNCTION app_current_org_id() SET search_path = public, pg_temp;
ALTER FUNCTION app_current_user_id() SET search_path = public, pg_temp;
ALTER FUNCTION app_has_role(TEXT[]) SET search_path = public, pg_temp;
ALTER FUNCTION app_valid_month_day(SMALLINT, SMALLINT) SET search_path = public, pg_temp;
ALTER FUNCTION app_reject_audit_change() SET search_path = public, pg_temp;
