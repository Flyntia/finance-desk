-- Chat among the advisors of a firm: one-to-one conversations and the "Tutto lo studio" group. Only the participants of a
-- conversation read and write in it (RLS on every table); files attached are stored in the firm's own storage folder.
CREATE TABLE IF NOT EXISTS chat_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('direct', 'group')),
  title TEXT,
  pair_key TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chat_members (
  thread_id UUID NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (thread_id, user_id)
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES chat_threads(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sender_id UUID NOT NULL REFERENCES users(id),
  body TEXT NOT NULL DEFAULT '' CHECK (length(body) <= 4000),
  file_key TEXT,
  file_name TEXT CHECK (length(file_name) <= 200),
  file_mime TEXT CHECK (file_mime IN ('application/pdf', 'image/png', 'image/jpeg')),
  file_size INT CHECK (file_size > 0 AND file_size <= 10485760),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CHECK (length(body) > 0 OR file_key IS NOT NULL),
  CHECK ((file_key IS NULL) = (file_name IS NULL) AND (file_key IS NULL) = (file_mime IS NULL))
);
CREATE INDEX IF NOT EXISTS chat_messages_thread ON chat_messages (thread_id, created_at);
CREATE INDEX IF NOT EXISTS chat_members_user ON chat_members (user_id);

-- Membership check without recursing into chat_members' own policy.
CREATE OR REPLACE FUNCTION app_is_chat_member(p_thread UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM chat_members m WHERE m.thread_id = p_thread AND m.user_id = app_current_user_id()
                 AND m.organization_id = app_current_org_id())
$$;

ALTER TABLE chat_threads ENABLE ROW LEVEL SECURITY;  ALTER TABLE chat_threads FORCE ROW LEVEL SECURITY;
ALTER TABLE chat_members ENABLE ROW LEVEL SECURITY;  ALTER TABLE chat_members FORCE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY; ALTER TABLE chat_messages FORCE ROW LEVEL SECURITY;
REVOKE ALL ON chat_threads, chat_members, chat_messages FROM finance_desk_app;
GRANT SELECT ON chat_threads, chat_members, chat_messages TO finance_desk_app;
GRANT UPDATE (last_read_at) ON chat_members TO finance_desk_app;
GRANT INSERT (thread_id, organization_id, sender_id, body, file_key, file_name, file_mime, file_size) ON chat_messages TO finance_desk_app;
CREATE POLICY chat_threads_read ON chat_threads FOR SELECT TO finance_desk_app
  USING (organization_id = app_current_org_id() AND app_is_chat_member(id));
CREATE POLICY chat_members_read ON chat_members FOR SELECT TO finance_desk_app
  USING (organization_id = app_current_org_id() AND app_is_chat_member(thread_id));
CREATE POLICY chat_members_read_mark ON chat_members FOR UPDATE TO finance_desk_app
  USING (organization_id = app_current_org_id() AND user_id = app_current_user_id())
  WITH CHECK (organization_id = app_current_org_id() AND user_id = app_current_user_id());
CREATE POLICY chat_messages_read ON chat_messages FOR SELECT TO finance_desk_app
  USING (organization_id = app_current_org_id() AND app_is_chat_member(thread_id));
CREATE POLICY chat_messages_send ON chat_messages FOR INSERT TO finance_desk_app
  WITH CHECK (organization_id = app_current_org_id() AND sender_id = app_current_user_id() AND app_is_chat_member(thread_id)
              AND app_has_role('owner', 'admin', 'advisor', 'analyst')
              AND (file_key IS NULL OR file_key ~ ('^' || app_current_org_id()::text || '/[0-9a-f]{64}\.(pdf|png|jpg)$')));

-- One-to-one conversation with a colleague of the same firm (created on first use).
CREATE OR REPLACE FUNCTION app_chat_direct(p_other UUID) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_org UUID := app_current_org_id(); v_me UUID := app_current_user_id(); v_key TEXT; v_id UUID;
BEGIN
  IF v_me IS NULL OR v_org IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  IF p_other = v_me THEN RAISE EXCEPTION 'cannot chat with yourself'; END IF;
  IF NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = v_org AND m.user_id = p_other AND u.is_active) THEN
    RAISE EXCEPTION 'colleague not in this firm';
  END IF;
  v_key := 'direct:' || v_org || ':' || least(v_me, p_other) || ':' || greatest(v_me, p_other);
  INSERT INTO chat_threads (organization_id, kind, pair_key) VALUES (v_org, 'direct', v_key) ON CONFLICT (pair_key) DO NOTHING;
  SELECT id INTO v_id FROM chat_threads WHERE pair_key = v_key;
  INSERT INTO chat_members (thread_id, organization_id, user_id) VALUES (v_id, v_org, v_me), (v_id, v_org, p_other) ON CONFLICT DO NOTHING;
  RETURN v_id;
END $$;

-- The whole-firm group; every active member of the firm is (re)added when it is opened.
CREATE OR REPLACE FUNCTION app_chat_studio() RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_org UUID := app_current_org_id(); v_id UUID;
BEGIN
  IF app_current_user_id() IS NULL OR v_org IS NULL THEN RAISE EXCEPTION 'not signed in'; END IF;
  INSERT INTO chat_threads (organization_id, kind, title, pair_key) VALUES (v_org, 'group', 'Tutto lo studio', 'studio:' || v_org)
    ON CONFLICT (pair_key) DO NOTHING;
  SELECT id INTO v_id FROM chat_threads WHERE pair_key = 'studio:' || v_org;
  INSERT INTO chat_members (thread_id, organization_id, user_id)
    SELECT v_id, v_org, m.user_id FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.organization_id = v_org AND u.is_active
    ON CONFLICT DO NOTHING;
  RETURN v_id;
END $$;

-- Names of the colleagues of the signed-in user's firm (for starting a conversation).
CREATE OR REPLACE FUNCTION app_chat_colleagues() RETURNS TABLE (user_id UUID, display_name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT u.id, u.display_name FROM memberships m JOIN users u ON u.id = m.user_id
   WHERE m.organization_id = app_current_org_id() AND u.is_active AND u.id <> app_current_user_id() ORDER BY u.display_name
$$;
-- Names of the senders and members of the user's own conversations.
CREATE OR REPLACE FUNCTION app_chat_names() RETURNS TABLE (user_id UUID, display_name TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT DISTINCT u.id, u.display_name FROM chat_members me JOIN chat_members o ON o.thread_id = me.thread_id JOIN users u ON u.id = o.user_id
   WHERE me.user_id = app_current_user_id() AND me.organization_id = app_current_org_id()
$$;
REVOKE EXECUTE ON FUNCTION app_is_chat_member(UUID), app_chat_direct(UUID), app_chat_studio(), app_chat_colleagues(), app_chat_names() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_is_chat_member(UUID), app_chat_direct(UUID), app_chat_studio(), app_chat_colleagues(), app_chat_names() TO finance_desk_app;
