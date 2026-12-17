-- Invitations: the owner (through Claude, from the command line) invites a colleague by email. Only the SHA-256 of the
-- one-time token is stored. The app role cannot read or change them: the sign-up page works through the database owner
-- connection and checks the token itself (packages/db/src/invitations.ts).
CREATE TABLE IF NOT EXISTS invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL CHECK (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  display_name TEXT NOT NULL CHECK (length(display_name) BETWEEN 2 AND 120),
  role TEXT NOT NULL DEFAULT 'advisor' CHECK (role IN ('admin', 'advisor', 'analyst', 'viewer')),
  token_sha256 TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  accepted_user_id UUID REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS invitations_org_email ON invitations (organization_id, lower(email));
ALTER TABLE invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE invitations FORCE ROW LEVEL SECURITY;
REVOKE ALL ON invitations FROM finance_desk_app;
