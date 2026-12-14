-- Finance Desk 0.5 (M1.4): team management hardening.
-- Fixes: an admin could UPDATE an owner's membership (the old policy only checked the NEW role),
-- the last owner could demote themselves, and assignments did not check that client and user
-- belong to the assignment's organization.

DROP POLICY IF EXISTS memberships_manage ON memberships;
CREATE POLICY memberships_manage ON memberships FOR ALL
  USING (organization_id = app_current_org_id()
         AND (app_has_role('owner') OR (app_has_role('admin') AND role <> 'owner')))
  WITH CHECK (organization_id = app_current_org_id()
              AND (app_has_role('owner') OR (app_has_role('admin') AND role <> 'owner')));

CREATE OR REPLACE FUNCTION app_keep_an_owner()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF OLD.role = 'owner' AND NEW.role <> 'owner' AND NOT EXISTS (
       SELECT 1 FROM memberships WHERE organization_id = OLD.organization_id
         AND role = 'owner' AND user_id <> OLD.user_id) THEN
    RAISE EXCEPTION 'forbidden: cannot demote the last owner';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS memberships_keep_owner ON memberships;
CREATE TRIGGER memberships_keep_owner BEFORE UPDATE ON memberships
  FOR EACH ROW EXECUTE FUNCTION app_keep_an_owner();

CREATE OR REPLACE FUNCTION app_check_assignment_scope()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM clients WHERE id = NEW.client_id AND organization_id = NEW.organization_id)
     OR NOT EXISTS (SELECT 1 FROM memberships WHERE user_id = NEW.user_id AND organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'client and user must belong to the same organization as the assignment';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS client_assignments_scope ON client_assignments;
CREATE TRIGGER client_assignments_scope BEFORE INSERT OR UPDATE ON client_assignments
  FOR EACH ROW EXECUTE FUNCTION app_check_assignment_scope();

-- Audited operations used by the Team page. Authorization is re-checked here AND by RLS.
CREATE OR REPLACE FUNCTION app_set_member_role(p_user UUID, p_role TEXT)
RETURNS VOID LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE old_role TEXT;
BEGIN
  IF NOT app_has_role('owner','admin') THEN RAISE EXCEPTION 'forbidden: owner or admin required'; END IF;
  IF p_role = 'owner' AND NOT app_has_role('owner') THEN RAISE EXCEPTION 'forbidden: only an owner can grant owner'; END IF;
  SELECT role INTO old_role FROM memberships WHERE organization_id = app_current_org_id() AND user_id = p_user;
  IF old_role IS NULL THEN RAISE EXCEPTION 'forbidden: user is not a member of this organization'; END IF;
  IF old_role = 'owner' AND NOT app_has_role('owner') THEN RAISE EXCEPTION 'forbidden: only an owner can change an owner'; END IF;
  IF old_role = p_role THEN RETURN; END IF;
  UPDATE memberships SET role = p_role WHERE organization_id = app_current_org_id() AND user_id = p_user;
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
    VALUES (app_current_org_id(), app_current_user_id(), 'member.role_changed', 'user', p_user,
            jsonb_build_object('from', old_role, 'to', p_role));
END $$;

CREATE OR REPLACE FUNCTION app_assign_client(p_client UUID, p_user UUID, p_level TEXT)
RETURNS VOID LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO client_assignments (organization_id, client_id, user_id, access_level, assigned_by)
    VALUES (app_current_org_id(), p_client, p_user, p_level, app_current_user_id())
    ON CONFLICT (client_id, user_id) DO UPDATE SET access_level = EXCLUDED.access_level, assigned_by = EXCLUDED.assigned_by;
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
    VALUES (app_current_org_id(), app_current_user_id(), 'client.assigned', 'client', p_client,
            jsonb_build_object('user', p_user, 'access_level', p_level));
END $$;

CREATE OR REPLACE FUNCTION app_unassign_client(p_client UUID, p_user UUID)
RETURNS VOID LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE n INTEGER;
BEGIN
  DELETE FROM client_assignments WHERE organization_id = app_current_org_id() AND client_id = p_client AND user_id = p_user;
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN RAISE EXCEPTION 'assignment not found or not permitted'; END IF;
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
    VALUES (app_current_org_id(), app_current_user_id(), 'client.unassigned', 'client', p_client, jsonb_build_object('user', p_user));
END $$;

REVOKE EXECUTE ON FUNCTION app_keep_an_owner(), app_check_assignment_scope(), app_set_member_role(UUID, TEXT),
  app_assign_client(UUID, UUID, TEXT), app_unassign_client(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_set_member_role(UUID, TEXT), app_assign_client(UUID, UUID, TEXT),
  app_unassign_client(UUID, UUID) TO finance_desk_app;
