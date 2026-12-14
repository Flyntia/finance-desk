-- Finance Desk 0.5 (M1.2): server-side session registry, revocation and member removal.
-- A session id issued by the identity provider (Supabase Auth `session_id` claim) must be registered
-- at login; every request checks it is still active. Revoking makes all the user's devices log out
-- at their next request, even if their access token has not expired yet.

CREATE TABLE IF NOT EXISTS user_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  auth_session_id TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_agent TEXT,
  revoked_at TIMESTAMPTZ,
  revoked_by UUID REFERENCES users(id),
  revoke_reason TEXT
);
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions(user_id) WHERE revoked_at IS NULL;

ALTER TABLE user_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_sessions_read ON user_sessions;
CREATE POLICY user_sessions_read ON user_sessions FOR SELECT
  USING (user_id = app_current_user_id()
         OR (app_has_role('owner','admin')
             AND user_id IN (SELECT user_id FROM memberships WHERE organization_id = app_current_org_id())));
DROP POLICY IF EXISTS user_sessions_insert_own ON user_sessions;
CREATE POLICY user_sessions_insert_own ON user_sessions FOR INSERT
  WITH CHECK (user_id = app_current_user_id() AND revoked_at IS NULL);
-- Users may only revoke (not un-revoke) their own sessions; admins use app_revoke_user_sessions().
DROP POLICY IF EXISTS user_sessions_update_own ON user_sessions;
CREATE POLICY user_sessions_update_own ON user_sessions FOR UPDATE
  USING (user_id = app_current_user_id()) WITH CHECK (user_id = app_current_user_id());
GRANT SELECT, INSERT, UPDATE ON user_sessions TO finance_desk_app;
REVOKE DELETE ON user_sessions FROM finance_desk_app;

CREATE OR REPLACE FUNCTION app_prevent_session_unrevoke()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS NULL THEN
    RAISE EXCEPTION 'a revoked session cannot be reactivated';
  END IF;
  IF NEW.user_id <> OLD.user_id OR NEW.auth_session_id <> OLD.auth_session_id THEN
    RAISE EXCEPTION 'session identity is immutable';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS user_sessions_no_unrevoke ON user_sessions;
CREATE TRIGGER user_sessions_no_unrevoke BEFORE UPDATE ON user_sessions
  FOR EACH ROW EXECUTE FUNCTION app_prevent_session_unrevoke();

-- True only for a registered, non-revoked session of the current (active) user.
CREATE OR REPLACE FUNCTION app_session_active(p_auth_session_id TEXT)
RETURNS BOOLEAN LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM user_sessions s JOIN users u ON u.id = s.user_id
    WHERE s.auth_session_id = p_auth_session_id AND s.user_id = app_current_user_id()
      AND s.revoked_at IS NULL AND u.is_active)
$$;

-- Owner/admin: log a member of the current organization out of every device.
-- Admins cannot target owners. Returns the number of sessions revoked.
CREATE OR REPLACE FUNCTION app_revoke_user_sessions(p_user UUID, p_reason TEXT)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE target_role TEXT; n INTEGER;
BEGIN
  IF NOT app_has_role('owner','admin') THEN RAISE EXCEPTION 'forbidden: owner or admin required'; END IF;
  SELECT role INTO target_role FROM memberships WHERE organization_id = app_current_org_id() AND user_id = p_user;
  IF target_role IS NULL THEN RAISE EXCEPTION 'forbidden: user is not a member of this organization'; END IF;
  IF target_role = 'owner' AND NOT app_has_role('owner') THEN RAISE EXCEPTION 'forbidden: only an owner can revoke an owner'; END IF;
  UPDATE user_sessions SET revoked_at = now(), revoked_by = app_current_user_id(), revoke_reason = p_reason
    WHERE user_id = p_user AND revoked_at IS NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
    VALUES (app_current_org_id(), app_current_user_id(), 'user.sessions_revoked', 'user', p_user,
            jsonb_build_object('sessions', n, 'reason', p_reason));
  RETURN n;
END $$;

-- Owner/admin: remove a member from the current organization: membership, client assignments, sessions.
-- The last owner cannot be removed; admins cannot remove owners.
CREATE OR REPLACE FUNCTION app_remove_member(p_user UUID, p_reason TEXT)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE target_role TEXT; owners INTEGER;
BEGIN
  IF NOT app_has_role('owner','admin') THEN RAISE EXCEPTION 'forbidden: owner or admin required'; END IF;
  SELECT role INTO target_role FROM memberships WHERE organization_id = app_current_org_id() AND user_id = p_user;
  IF target_role IS NULL THEN RAISE EXCEPTION 'forbidden: user is not a member of this organization'; END IF;
  IF target_role = 'owner' THEN
    IF NOT app_has_role('owner') THEN RAISE EXCEPTION 'forbidden: only an owner can remove an owner'; END IF;
    SELECT count(*) INTO owners FROM memberships WHERE organization_id = app_current_org_id() AND role = 'owner';
    IF owners <= 1 THEN RAISE EXCEPTION 'forbidden: cannot remove the last owner'; END IF;
  END IF;
  PERFORM app_revoke_user_sessions(p_user, coalesce(p_reason, 'member removed'));
  DELETE FROM client_assignments WHERE organization_id = app_current_org_id() AND user_id = p_user;
  DELETE FROM memberships WHERE organization_id = app_current_org_id() AND user_id = p_user;
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
    VALUES (app_current_org_id(), app_current_user_id(), 'member.removed', 'user', p_user,
            jsonb_build_object('previous_role', target_role, 'reason', p_reason));
END $$;

REVOKE EXECUTE ON FUNCTION app_session_active(TEXT), app_revoke_user_sessions(UUID, TEXT),
  app_remove_member(UUID, TEXT), app_prevent_session_unrevoke() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_session_active(TEXT), app_revoke_user_sessions(UUID, TEXT),
  app_remove_member(UUID, TEXT) TO finance_desk_app;
