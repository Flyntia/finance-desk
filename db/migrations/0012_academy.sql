-- Finance Desk 0.8 (M4): Academy progress (spaced repetition on verified product facts).
-- Each person sees and writes only their own progress, inside the current organization.
CREATE TABLE IF NOT EXISTS academy_progress (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fact_id UUID NOT NULL REFERENCES product_facts(id) ON DELETE CASCADE,
  box SMALLINT NOT NULL DEFAULT 0 CHECK (box BETWEEN 0 AND 5),
  due_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  correct_count INTEGER NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  wrong_count INTEGER NOT NULL DEFAULT 0 CHECK (wrong_count >= 0),
  last_answered_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, fact_id)
);
CREATE INDEX IF NOT EXISTS academy_progress_due_idx ON academy_progress(user_id, due_at);

ALTER TABLE academy_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE academy_progress FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS academy_progress_own ON academy_progress;
CREATE POLICY academy_progress_own ON academy_progress FOR ALL
  USING (user_id = app_current_user_id() AND organization_id = app_current_org_id() AND app_current_role() IS NOT NULL)
  WITH CHECK (user_id = app_current_user_id() AND organization_id = app_current_org_id() AND app_current_role() IS NOT NULL);
GRANT SELECT, INSERT, UPDATE ON academy_progress TO finance_desk_app;

-- Progress can only be recorded on verified facts of the same organization.
CREATE OR REPLACE FUNCTION app_check_academy_fact()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM product_facts f WHERE f.id = NEW.fact_id AND f.organization_id = NEW.organization_id
                 AND f.verified_status = 'human_verified') THEN
    RAISE EXCEPTION 'academy progress requires a verified fact of the same organization';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS academy_progress_fact ON academy_progress;
CREATE TRIGGER academy_progress_fact BEFORE INSERT OR UPDATE ON academy_progress
  FOR EACH ROW EXECUTE FUNCTION app_check_academy_fact();
REVOKE EXECUTE ON FUNCTION app_check_academy_fact() FROM PUBLIC;
