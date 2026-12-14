-- Finance Desk 0.3: CRM, relationship intelligence and opportunity workflow.
-- Apply only after migrations 0001 and 0002 in a development environment.
-- Production use requires security review and role-specific authorization.

CREATE TABLE IF NOT EXISTS client_preferences (
  client_id UUID PRIMARY KEY REFERENCES clients(id) ON DELETE CASCADE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  preferred_channel TEXT CHECK (preferred_channel IN ('whatsapp','email','phone','none')),
  birthday_month SMALLINT CHECK (birthday_month BETWEEN 1 AND 12),
  birthday_day SMALLINT CHECK (birthday_day BETWEEN 1 AND 31),
  birthday_year SMALLINT,
  birthday_reminders_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_service_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_opt_in_recorded_at TIMESTAMPTZ,
  whatsapp_opt_in_source TEXT,
  whatsapp_opt_out_at TIMESTAMPTZ,
  communication_notes TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS client_segments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  criteria JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS client_segment_members (
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  segment_id UUID NOT NULL REFERENCES client_segments(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  matched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  match_explanation JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (segment_id, client_id)
);

CREATE TABLE IF NOT EXISTS client_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id UUID REFERENCES clients(id) ON DELETE CASCADE,
  assigned_to UUID REFERENCES users(id),
  task_type TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  due_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','in_progress','completed','dismissed')),
  priority TEXT NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low','normal','high')),
  origin TEXT NOT NULL DEFAULT 'manual'
    CHECK (origin IN ('manual','birthday','product_opportunity','maturity','review_due','follow_up','system')),
  related_product_id UUID REFERENCES products(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS client_interactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id),
  channel TEXT NOT NULL CHECK (channel IN ('in_person','phone','whatsapp','email','video','other')),
  interaction_type TEXT NOT NULL,
  summary TEXT,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  follow_up_task_id UUID REFERENCES client_tasks(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS communication_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp','email')),
  purpose TEXT NOT NULL CHECK (purpose IN ('birthday','service','appointment','follow_up','marketing','other')),
  body TEXT NOT NULL,
  approval_status TEXT NOT NULL DEFAULT 'internal_draft'
    CHECK (approval_status IN ('internal_draft','compliance_review','approved','rejected')),
  external_template_id TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS communication_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES users(id),
  channel TEXT NOT NULL,
  purpose TEXT NOT NULL,
  template_id UUID REFERENCES communication_templates(id),
  status TEXT NOT NULL DEFAULT 'drafted'
    CHECK (status IN ('drafted','opened_in_app','sent','delivered','failed','cancelled')),
  message_reference TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS product_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  rationale TEXT NOT NULL,
  evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'needs_review'
    CHECK (status IN ('needs_review','approved_for_advisor_review','closed','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS opportunity_client_matches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  opportunity_id UUID NOT NULL REFERENCES product_opportunities(id) ON DELETE CASCADE,
  client_id UUID NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  match_reasons JSONB NOT NULL DEFAULT '{}'::jsonb,
  missing_information JSONB NOT NULL DEFAULT '[]'::jsonb,
  suitability_assessment_status TEXT NOT NULL DEFAULT 'not_assessed'
    CHECK (suitability_assessment_status IN ('not_assessed','requires_review','completed','not_suitable','insufficient_information')),
  workflow_status TEXT NOT NULL DEFAULT 'suggested'
    CHECK (workflow_status IN ('suggested','advisor_review','contact_planned','dismissed','converted_to_task')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  UNIQUE (opportunity_id, client_id)
);

CREATE INDEX IF NOT EXISTS client_tasks_due_idx ON client_tasks(organization_id, assigned_to, due_at)
  WHERE status IN ('open','in_progress');
CREATE INDEX IF NOT EXISTS interactions_client_time_idx ON client_interactions(client_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS opportunity_matches_client_idx ON opportunity_client_matches(organization_id, client_id);
CREATE INDEX IF NOT EXISTS communication_events_client_time_idx ON communication_events(client_id, created_at DESC);

-- Tenant isolation. Backend must set app.organization_id from verified membership
-- inside the same transaction. The browser must never set this value.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'client_preferences','client_segments','client_segment_members',
    'client_tasks','client_interactions','communication_templates',
    'communication_events','product_opportunities','opportunity_client_matches'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_org_isolation', t);
    EXECUTE format(
      'CREATE POLICY %I ON %I USING (organization_id = app_current_org_id()) WITH CHECK (organization_id = app_current_org_id())',
      t || '_org_isolation', t
    );
  END LOOP;
END $$;

-- Reminder: RLS does not replace row-level assignment checks. Implement authorization
-- so advisors see only clients assigned to them unless explicitly granted wider access.
-- Date of birth is optional and should be collected only when necessary and authorized.
-- Prefer month/day for birthday reminders when the year is not needed.
