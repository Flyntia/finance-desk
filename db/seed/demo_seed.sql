-- Finance Desk — SYNTHETIC demo data. Every name, email and value here is invented.
-- Never add real client data to this file. Emails use the reserved .test domain.
-- Fixed UUIDs are used by the automated tests (packages/db/test/fixtures.ts).

INSERT INTO organizations (id, name) VALUES
  ('0a000000-0000-4000-8000-000000000001', 'Studio Demo Alfa'),
  ('0a000000-0000-4000-8000-000000000002', 'Studio Demo Beta');

INSERT INTO users (id, email, display_name, is_active) VALUES
  ('0b000000-0000-4000-8000-000000000001', 'owner.alfa@example.test',    'Olivia Titolare (demo)', TRUE),
  ('0b000000-0000-4000-8000-000000000002', 'admin.alfa@example.test',    'Adriano Admin (demo)',  TRUE),
  ('0b000000-0000-4000-8000-000000000003', 'advisor1.alfa@example.test', 'Vera Consulente (demo)', TRUE),
  ('0b000000-0000-4000-8000-000000000004', 'advisor2.alfa@example.test', 'Marco Consulente (demo)', TRUE),
  ('0b000000-0000-4000-8000-000000000005', 'analyst.alfa@example.test',  'Anna Analista (demo)',  TRUE),
  ('0b000000-0000-4000-8000-000000000006', 'viewer.alfa@example.test',   'Victor Lettore (demo)', TRUE),
  ('0b000000-0000-4000-8000-000000000007', 'owner.beta@example.test',    'Bruno Titolare (demo)', TRUE),
  ('0b000000-0000-4000-8000-000000000008', 'advisor.beta@example.test',  'Bea Consulente (demo)', TRUE),
  ('0b000000-0000-4000-8000-000000000009', 'ex.alfa@example.test',       'Ex Collaboratore (demo)', FALSE);

INSERT INTO memberships (organization_id, user_id, role) VALUES
  ('0a000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000001', 'owner'),
  ('0a000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000002', 'admin'),
  ('0a000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000003', 'advisor'),
  ('0a000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000004', 'advisor'),
  ('0a000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000005', 'analyst'),
  ('0a000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000006', 'viewer'),
  ('0a000000-0000-4000-8000-000000000002', '0b000000-0000-4000-8000-000000000007', 'owner'),
  ('0a000000-0000-4000-8000-000000000002', '0b000000-0000-4000-8000-000000000008', 'advisor'),
  ('0a000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000009', 'advisor');

INSERT INTO clients (id, organization_id, client_reference, display_name, created_by) VALUES
  ('0c000000-0000-4000-8000-000000000001', '0a000000-0000-4000-8000-000000000001', 'DEMO-A-001', 'Cliente Demo Rossi',   '0b000000-0000-4000-8000-000000000003'),
  ('0c000000-0000-4000-8000-000000000002', '0a000000-0000-4000-8000-000000000001', 'DEMO-A-002', 'Cliente Demo Bianchi', '0b000000-0000-4000-8000-000000000004'),
  ('0c000000-0000-4000-8000-000000000003', '0a000000-0000-4000-8000-000000000001', 'DEMO-A-003', 'Cliente Demo Verdi',   '0b000000-0000-4000-8000-000000000001'),
  ('0c000000-0000-4000-8000-000000000004', '0a000000-0000-4000-8000-000000000002', 'DEMO-B-001', 'Cliente Demo Neri',    '0b000000-0000-4000-8000-000000000008');

INSERT INTO client_assignments (organization_id, client_id, user_id, access_level) VALUES
  ('0a000000-0000-4000-8000-000000000001', '0c000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000003', 'primary'),
  ('0a000000-0000-4000-8000-000000000001', '0c000000-0000-4000-8000-000000000002', '0b000000-0000-4000-8000-000000000004', 'primary'),
  ('0a000000-0000-4000-8000-000000000001', '0c000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000006', 'read_only'),
  ('0a000000-0000-4000-8000-000000000001', '0c000000-0000-4000-8000-000000000002', '0b000000-0000-4000-8000-000000000009', 'primary'),
  ('0a000000-0000-4000-8000-000000000002', '0c000000-0000-4000-8000-000000000004', '0b000000-0000-4000-8000-000000000008', 'primary');

-- Contact details are fictitious: the +39 000 prefix does not exist.
UPDATE clients SET first_name = 'Mario',  phone_e164 = '+390000000001' WHERE id = '0c000000-0000-4000-8000-000000000001';
UPDATE clients SET first_name = 'Giulia', phone_e164 = '+390000000002', email = 'bianchi@example.invalid' WHERE id = '0c000000-0000-4000-8000-000000000002';
UPDATE clients SET first_name = 'Luca' WHERE id = '0c000000-0000-4000-8000-000000000004';

INSERT INTO client_preferences (client_id, organization_id, preferred_channel, birthday_month, birthday_day, birthday_reminders_enabled,
  whatsapp_service_opt_in, whatsapp_opt_in_recorded_at, whatsapp_opt_in_source) VALUES
  ('0c000000-0000-4000-8000-000000000001', '0a000000-0000-4000-8000-000000000001', 'whatsapp', 3, 14, TRUE, TRUE, '2026-01-15T10:00:00Z', 'Modulo privacy firmato in studio (demo)'),
  ('0c000000-0000-4000-8000-000000000002', '0a000000-0000-4000-8000-000000000001', 'email',    11, 2, FALSE, FALSE, NULL, NULL),
  ('0c000000-0000-4000-8000-000000000004', '0a000000-0000-4000-8000-000000000002', 'phone',    7, 30, TRUE, FALSE, NULL, NULL);

INSERT INTO communication_templates (id, organization_id, name, channel, purpose, body, approval_status) VALUES
  ('0e000000-0000-4000-8000-000000000001', '0a000000-0000-4000-8000-000000000001', 'Auguri di compleanno', 'whatsapp', 'birthday',
   'Ciao {nome}, tanti auguri di buon compleanno da {consulente}!', 'internal_draft'),
  ('0e000000-0000-4000-8000-000000000002', '0a000000-0000-4000-8000-000000000001', 'Promemoria appuntamento', 'whatsapp', 'appointment',
   'Buongiorno {nome}, le ricordo il nostro appuntamento. A presto, {consulente}', 'internal_draft');
UPDATE communication_templates SET approval_status = 'approved' WHERE id = '0e000000-0000-4000-8000-000000000001';

INSERT INTO client_tasks (organization_id, client_id, assigned_to, task_type, title, origin) VALUES
  ('0a000000-0000-4000-8000-000000000001', '0c000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000003', 'call', 'Richiamare per revisione annuale (demo)', 'review_due'),
  ('0a000000-0000-4000-8000-000000000001', '0c000000-0000-4000-8000-000000000002', '0b000000-0000-4000-8000-000000000004', 'meeting', 'Fissare appuntamento (demo)', 'follow_up'),
  ('0a000000-0000-4000-8000-000000000002', '0c000000-0000-4000-8000-000000000004', '0b000000-0000-4000-8000-000000000008', 'call', 'Telefonata di cortesia (demo)', 'manual');

INSERT INTO products (id, organization_id, name, issuer, category, status) VALUES
  ('0d000000-0000-4000-8000-000000000001', '0a000000-0000-4000-8000-000000000001', 'Fondo Demo Obbligazionario', 'Emittente Fittizio Spa', 'fondi', 'unverified'),
  ('0d000000-0000-4000-8000-000000000002', '0a000000-0000-4000-8000-000000000002', 'Polizza Demo Protezione',    'Compagnia Fittizia Spa', 'protezione', 'unverified');

INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id) VALUES
  ('0a000000-0000-4000-8000-000000000001', '0b000000-0000-4000-8000-000000000001', 'seed.loaded', 'organization', '0a000000-0000-4000-8000-000000000001'),
  ('0a000000-0000-4000-8000-000000000002', '0b000000-0000-4000-8000-000000000007', 'seed.loaded', 'organization', '0a000000-0000-4000-8000-000000000002');

-- Demo identity-provider subjects (no real accounts). Real subjects come from Supabase Auth user ids.
UPDATE users SET auth_subject = 'demo|' || split_part(email, '@', 1);
