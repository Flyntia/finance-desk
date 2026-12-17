-- Advisor card printed on the reports each advisor generates: title, contacts, own logo. Written only by the owner's
-- command-line tool (database owner, "changes only through Claude"); members of the firm read it.
CREATE TABLE IF NOT EXISTS advisor_profiles (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT CHECK (length(title) <= 120),
  phone TEXT CHECK (length(phone) <= 40),
  email TEXT CHECK (length(email) <= 200),
  office TEXT CHECK (length(office) <= 200),
  website TEXT CHECK (length(website) <= 200),
  logo_storage_key TEXT,
  logo_mime TEXT CHECK (logo_mime IN ('image/png', 'image/jpeg')),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id)
);
ALTER TABLE advisor_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE advisor_profiles FORCE ROW LEVEL SECURITY;
REVOKE ALL ON advisor_profiles FROM finance_desk_app;
GRANT SELECT ON advisor_profiles TO finance_desk_app;
CREATE POLICY advisor_profiles_read ON advisor_profiles FOR SELECT TO finance_desk_app USING (organization_id = app_current_org_id());
