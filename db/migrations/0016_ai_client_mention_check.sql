-- Finance Desk 1.1 (M7): before a question goes to an AI provider, check whether it names ANY client of the firm,
-- including clients the asking advisor cannot see. Returns only true/false: no name is revealed.
CREATE OR REPLACE FUNCTION app_text_mentions_client(q TEXT)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH t AS (SELECT ' ' || lower(regexp_replace(coalesce(q, ''), '[^[:alnum:]]+', ' ', 'g')) || ' ' AS s)
  SELECT app_current_role() IS NOT NULL AND EXISTS (
    SELECT 1 FROM clients c, t
     WHERE c.organization_id = app_current_org_id()
       AND length(trim(c.display_name)) >= 3
       AND position(' ' || trim(lower(regexp_replace(c.display_name, '[^[:alnum:]]+', ' ', 'g'))) || ' ' IN t.s) > 0)
$$;
REVOKE EXECUTE ON FUNCTION app_text_mentions_client(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_text_mentions_client(TEXT) TO finance_desk_app;
