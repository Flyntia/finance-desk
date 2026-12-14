-- Finance Desk 0.9 (M5): client contacts, consent rules, message templates and manual message outcomes.
-- Principles (brief + CLAUDE.md): Finance Desk never contacts clients by itself. It prepares a message, the
-- advisor opens WhatsApp and sends it personally, then records the outcome. The database refuses to prepare a
-- WhatsApp message without the client's consent, and an opt-out always wins.

-- 1. Contact details.
ALTER TABLE clients ADD COLUMN IF NOT EXISTS first_name TEXT CHECK (first_name IS NULL OR length(first_name) BETWEEN 1 AND 80);
ALTER TABLE clients ADD COLUMN IF NOT EXISTS phone_e164 TEXT CHECK (phone_e164 IS NULL OR phone_e164 ~ '^\+[1-9][0-9]{6,14}$');
ALTER TABLE clients ADD COLUMN IF NOT EXISTS email TEXT CHECK (email IS NULL OR (length(email) <= 254 AND email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
ALTER TABLE clients ADD COLUMN IF NOT EXISTS notes TEXT CHECK (notes IS NULL OR length(notes) <= 2000);
CREATE UNIQUE INDEX IF NOT EXISTS clients_org_phone_uidx ON clients(organization_id, phone_e164) WHERE phone_e164 IS NOT NULL;

-- 2. Consent: an opt-in needs when and how it was collected; an opt-out clears every opt-in. Every change is audited.
CREATE OR REPLACE FUNCTION app_guard_client_consent()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE was_service BOOLEAN := FALSE; was_marketing BOOLEAN := FALSE; was_out TIMESTAMPTZ;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    was_service := OLD.whatsapp_service_opt_in; was_marketing := OLD.whatsapp_marketing_opt_in; was_out := OLD.whatsapp_opt_out_at;
    IF NEW.client_id <> OLD.client_id OR NEW.organization_id <> OLD.organization_id THEN
      RAISE EXCEPTION 'preferences cannot move to another client';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM clients c WHERE c.id = NEW.client_id AND c.organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'preferences must belong to a client of the same organization';
  END IF;
  -- INSERT ... ON CONFLICT DO UPDATE fires this trigger on the proposed row too: if the row exists,
  -- the UPDATE trigger that follows does the checks and the audit, so nothing is counted twice.
  IF TG_OP = 'INSERT' AND EXISTS (SELECT 1 FROM client_preferences WHERE client_id = NEW.client_id) THEN
    RETURN NEW;
  END IF;
  IF NEW.whatsapp_opt_out_at IS NOT NULL THEN
    NEW.whatsapp_service_opt_in := FALSE;
    NEW.whatsapp_marketing_opt_in := FALSE;
  END IF;
  IF (NEW.whatsapp_service_opt_in AND NOT was_service) OR (NEW.whatsapp_marketing_opt_in AND NOT was_marketing) THEN
    IF NEW.whatsapp_opt_in_recorded_at IS NULL OR coalesce(btrim(NEW.whatsapp_opt_in_source), '') = '' THEN
      RAISE EXCEPTION 'an opt-in needs the date and the source of the consent';
    END IF;
  END IF;
  IF NEW.whatsapp_marketing_opt_in AND NOT NEW.whatsapp_service_opt_in THEN
    RAISE EXCEPTION 'marketing consent requires service consent';
  END IF;
  IF NEW.whatsapp_service_opt_in IS DISTINCT FROM was_service OR NEW.whatsapp_marketing_opt_in IS DISTINCT FROM was_marketing
     OR NEW.whatsapp_opt_out_at IS DISTINCT FROM was_out THEN
    INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
      VALUES (NEW.organization_id, app_current_user_id(), 'client.consent_changed', 'client', NEW.client_id,
              jsonb_build_object('service', NEW.whatsapp_service_opt_in, 'marketing', NEW.whatsapp_marketing_opt_in,
                                 'opt_out', NEW.whatsapp_opt_out_at IS NOT NULL, 'source', NEW.whatsapp_opt_in_source));
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS client_preferences_consent ON client_preferences;
CREATE TRIGGER client_preferences_consent BEFORE INSERT OR UPDATE ON client_preferences
  FOR EACH ROW EXECUTE FUNCTION app_guard_client_consent();

-- 3. Templates: drafts by anyone who can write; approval only by owner/admin; editing an approved text un-approves it.
CREATE OR REPLACE FUNCTION app_guard_template()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  -- Rules apply to the application role (every user request). The database owner (migrations, seed) is trusted.
  IF current_user <> 'finance_desk_app' THEN NEW.updated_at := now(); RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.approval_status NOT IN ('internal_draft','compliance_review') THEN
      RAISE EXCEPTION 'a new template starts as a draft';
    END IF;
    NEW.created_by := app_current_user_id();
    RETURN NEW;
  END IF;
  IF NEW.body IS DISTINCT FROM OLD.body AND OLD.approval_status = 'approved' AND NEW.approval_status = 'approved' THEN
    NEW.approval_status := 'internal_draft';
  END IF;
  IF NEW.approval_status IS DISTINCT FROM OLD.approval_status AND NEW.approval_status IN ('approved','rejected')
     AND NOT app_has_role('owner','admin') THEN
    RAISE EXCEPTION 'forbidden: only an owner or admin can approve templates';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS communication_templates_guard ON communication_templates;
CREATE TRIGGER communication_templates_guard BEFORE INSERT OR UPDATE ON communication_templates
  FOR EACH ROW EXECUTE FUNCTION app_guard_template();
DROP POLICY IF EXISTS communication_templates_writers ON communication_templates;
CREATE POLICY communication_templates_writers ON communication_templates AS RESTRICTIVE FOR INSERT
  WITH CHECK (app_has_role('owner','admin','advisor'));

-- 4. Message events: prepared only with consent and an approved template; outcome recorded by the sender.
CREATE OR REPLACE FUNCTION app_guard_message_event()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE p client_preferences%ROWTYPE; phone TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.actor_user_id := app_current_user_id();
    IF NEW.status NOT IN ('drafted','opened_in_app') THEN RAISE EXCEPTION 'a message starts as drafted or opened'; END IF;
    SELECT phone_e164 INTO phone FROM clients WHERE id = NEW.client_id AND organization_id = NEW.organization_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'client not found in this organization'; END IF;
    IF NEW.template_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM communication_templates t WHERE t.id = NEW.template_id AND t.organization_id = NEW.organization_id
           AND t.approval_status = 'approved' AND t.channel = NEW.channel AND t.purpose = NEW.purpose) THEN
      RAISE EXCEPTION 'the template must be approved and match channel and purpose';
    END IF;
    IF NEW.channel = 'whatsapp' THEN
      IF phone IS NULL THEN RAISE EXCEPTION 'no phone number for this client'; END IF;
      SELECT * INTO p FROM client_preferences WHERE client_id = NEW.client_id;
      IF NOT FOUND OR p.whatsapp_opt_out_at IS NOT NULL OR NOT p.whatsapp_service_opt_in THEN
        RAISE EXCEPTION 'no WhatsApp consent for this client';
      END IF;
      IF NEW.purpose = 'marketing' AND NOT p.whatsapp_marketing_opt_in THEN
        RAISE EXCEPTION 'no WhatsApp marketing consent for this client';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.client_id <> OLD.client_id OR NEW.channel <> OLD.channel OR NEW.purpose <> OLD.purpose
     OR NEW.template_id IS DISTINCT FROM OLD.template_id OR NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id
     OR NEW.organization_id <> OLD.organization_id OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'only the outcome of a message can change';
  END IF;
  IF OLD.actor_user_id IS DISTINCT FROM app_current_user_id() THEN
    RAISE EXCEPTION 'only the person who prepared the message records its outcome';
  END IF;
  IF OLD.status IN ('sent','delivered','failed','cancelled') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'the outcome of this message is already recorded';
  END IF;
  IF NEW.status = 'sent' AND NEW.sent_at IS NULL THEN NEW.sent_at := now(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS communication_events_guard ON communication_events;
CREATE TRIGGER communication_events_guard BEFORE INSERT OR UPDATE ON communication_events
  FOR EACH ROW EXECUTE FUNCTION app_guard_message_event();

-- 5. Tasks go to members of the organization; interactions are signed by whoever records them.
CREATE OR REPLACE FUNCTION app_guard_task()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.assigned_to IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM memberships m WHERE m.user_id = NEW.assigned_to AND m.organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'a task can only be assigned to a member of the organization';
  END IF;
  IF NEW.status = 'completed' AND NEW.completed_at IS NULL THEN NEW.completed_at := now(); END IF;
  IF NEW.status <> 'completed' THEN NEW.completed_at := NULL; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS client_tasks_guard ON client_tasks;
CREATE TRIGGER client_tasks_guard BEFORE INSERT OR UPDATE ON client_tasks
  FOR EACH ROW EXECUTE FUNCTION app_guard_task();

CREATE OR REPLACE FUNCTION app_sign_interaction()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.actor_user_id := app_current_user_id();
  ELSIF NEW.actor_user_id IS DISTINCT FROM OLD.actor_user_id THEN
    RAISE EXCEPTION 'the author of an interaction cannot change';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS client_interactions_sign ON client_interactions;
CREATE TRIGGER client_interactions_sign BEFORE INSERT OR UPDATE ON client_interactions
  FOR EACH ROW EXECUTE FUNCTION app_sign_interaction();

-- 6. Birthdays on a date, among the clients the caller can see (RLS applies: SECURITY INVOKER).
--    29 February birthdays are celebrated on 28 February in non-leap years.
CREATE OR REPLACE FUNCTION app_birthdays_on(p_date DATE)
RETURNS TABLE (client_id UUID, display_name TEXT, first_name TEXT, birthday_year SMALLINT)
LANGUAGE SQL STABLE SET search_path = public, pg_temp AS $$
  SELECT c.id, c.display_name, c.first_name, p.birthday_year
    FROM clients c JOIN client_preferences p ON p.client_id = c.id
   WHERE c.organization_id = app_current_org_id() AND c.status = 'active' AND p.birthday_reminders_enabled
     AND ( (p.birthday_month = extract(month FROM p_date) AND p.birthday_day = extract(day FROM p_date))
        OR (p.birthday_month = 2 AND p.birthday_day = 29 AND extract(month FROM p_date) = 2 AND extract(day FROM p_date) = 28
            AND NOT (extract(year FROM p_date)::int % 4 = 0 AND (extract(year FROM p_date)::int % 100 <> 0 OR extract(year FROM p_date)::int % 400 = 0))) )
   ORDER BY c.display_name
$$;

REVOKE EXECUTE ON FUNCTION app_guard_client_consent(), app_guard_template(), app_guard_message_event(), app_guard_task(),
  app_sign_interaction(), app_birthdays_on(DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_birthdays_on(DATE) TO finance_desk_app;

-- 7. Creating a client: owner/admin/advisor. An advisor becomes the primary advisor of the client they create
--    (otherwise they could not see it). Audited. Returns the new id.
CREATE OR REPLACE FUNCTION app_create_client(p_display_name TEXT, p_first_name TEXT, p_phone TEXT, p_email TEXT, p_reference TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE new_id UUID;
BEGIN
  IF NOT app_has_role('owner','admin','advisor') THEN RAISE EXCEPTION 'forbidden: cannot create clients'; END IF;
  IF coalesce(length(btrim(p_display_name)), 0) NOT BETWEEN 2 AND 200 THEN RAISE EXCEPTION 'invalid client name'; END IF;
  INSERT INTO clients (organization_id, display_name, first_name, phone_e164, email, client_reference, created_by)
    VALUES (app_current_org_id(), btrim(p_display_name), nullif(btrim(p_first_name), ''), p_phone, nullif(lower(btrim(p_email)), ''),
            nullif(btrim(p_reference), ''), app_current_user_id())
    RETURNING id INTO new_id;
  IF app_current_role() = 'advisor' THEN
    INSERT INTO client_assignments (organization_id, client_id, user_id, access_level, assigned_by)
      VALUES (app_current_org_id(), new_id, app_current_user_id(), 'primary', app_current_user_id());
  END IF;
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id)
    VALUES (app_current_org_id(), app_current_user_id(), 'client.created', 'client', new_id);
  RETURN new_id;
END $$;
REVOKE EXECUTE ON FUNCTION app_create_client(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_create_client(TEXT, TEXT, TEXT, TEXT, TEXT) TO finance_desk_app;
