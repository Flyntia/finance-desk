-- Finance Desk 0.5 (M1.1): map an authenticated identity-provider subject to a Finance Desk user.
-- The backend receives a verified subject (e.g. Supabase Auth user id) from the auth layer and calls
-- this function as finance_desk_app BEFORE any tenant context exists. Only active users resolve.
CREATE OR REPLACE FUNCTION app_user_id_for_subject(p_subject TEXT)
RETURNS UUID LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id FROM users WHERE auth_subject = p_subject AND is_active
$$;
REVOKE EXECUTE ON FUNCTION app_user_id_for_subject(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_user_id_for_subject(TEXT) TO finance_desk_app;
