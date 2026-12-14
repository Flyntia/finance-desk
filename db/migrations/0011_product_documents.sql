-- Finance Desk 0.7 (M3): product documents (KID), page text, extracted facts and human review.
-- Rules:
--  * only owner/admin/analyst write product documents, page text and facts (advisors/viewers read);
--  * a product document is stored once per organization (same SHA-256 = same file);
--  * a fact is born "machine_extracted"/"unverified" and becomes "human_verified" or "disputed" only
--    through app_review_fact(), which records who and when, and writes the audit log;
--  * a fact's provenance (document, page, key, product) is immutable.

ALTER TABLE documents ADD COLUMN IF NOT EXISTS page_count INTEGER CHECK (page_count IS NULL OR page_count >= 0);
CREATE UNIQUE INDEX IF NOT EXISTS documents_product_sha_uidx ON documents(organization_id, sha256) WHERE client_id IS NULL;

ALTER TABLE product_facts ADD COLUMN IF NOT EXISTS source_snippet TEXT;
ALTER TABLE product_facts ADD COLUMN IF NOT EXISTS extraction_method TEXT;
ALTER TABLE product_facts ADD COLUMN IF NOT EXISTS machine_value JSONB;
ALTER TABLE product_facts ADD COLUMN IF NOT EXISTS verified_by UUID REFERENCES users(id);
ALTER TABLE product_facts ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE product_facts ADD COLUMN IF NOT EXISTS review_note TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS product_facts_doc_key_uidx ON product_facts(source_document_id, fact_key);

-- Writers of product knowledge.
DROP POLICY IF EXISTS documents_product_insert ON documents;
CREATE POLICY documents_product_insert ON documents AS RESTRICTIVE FOR INSERT
  WITH CHECK (client_id IS NOT NULL OR app_has_role('owner','admin','analyst'));
DROP POLICY IF EXISTS documents_product_update ON documents;
CREATE POLICY documents_product_update ON documents AS RESTRICTIVE FOR UPDATE
  USING (client_id IS NOT NULL OR app_has_role('owner','admin','analyst'))
  WITH CHECK (client_id IS NOT NULL OR app_has_role('owner','admin','analyst'));
DROP POLICY IF EXISTS documents_product_delete ON documents;
CREATE POLICY documents_product_delete ON documents AS RESTRICTIVE FOR DELETE
  USING (client_id IS NOT NULL OR app_has_role('owner','admin'));

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['document_extractions','product_facts'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_writers_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR INSERT WITH CHECK (app_has_role(''owner'',''admin'',''analyst''))', t || '_writers_insert', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_writers_update', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR UPDATE USING (app_has_role(''owner'',''admin'',''analyst'')) WITH CHECK (app_has_role(''owner'',''admin'',''analyst''))', t || '_writers_update', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I', t || '_writers_delete', t);
    EXECUTE format('CREATE POLICY %I ON %I AS RESTRICTIVE FOR DELETE USING (app_has_role(''owner'',''admin''))', t || '_writers_delete', t);
  END LOOP;
END $$;

-- Page text must belong to a document of the same organization.
CREATE OR REPLACE FUNCTION app_check_extraction_scope()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM documents d WHERE d.id = NEW.document_id AND d.organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'extraction must reference a document of the same organization';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS document_extractions_scope ON document_extractions;
CREATE TRIGGER document_extractions_scope BEFORE INSERT OR UPDATE ON document_extractions
  FOR EACH ROW EXECUTE FUNCTION app_check_extraction_scope();

CREATE OR REPLACE FUNCTION app_guard_product_fact()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.verified_status NOT IN ('unverified','machine_extracted') OR NEW.verified_by IS NOT NULL OR NEW.verified_at IS NOT NULL THEN
      RAISE EXCEPTION 'a new fact must start unverified: use app_review_fact() to verify it';
    END IF;
    IF NEW.organization_id IS NULL
       OR NOT EXISTS (SELECT 1 FROM products p WHERE p.id = NEW.product_id AND p.organization_id = NEW.organization_id)
       OR (NEW.source_document_id IS NOT NULL AND NOT EXISTS (
             SELECT 1 FROM documents d WHERE d.id = NEW.source_document_id AND d.organization_id = NEW.organization_id)) THEN
      RAISE EXCEPTION 'fact, product and source document must belong to the same organization';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.product_id <> OLD.product_id OR NEW.fact_key <> OLD.fact_key
     OR NEW.source_document_id IS DISTINCT FROM OLD.source_document_id OR NEW.source_page IS DISTINCT FROM OLD.source_page
     OR NEW.organization_id IS DISTINCT FROM OLD.organization_id THEN
    RAISE EXCEPTION 'fact provenance (product, key, document, page) is immutable';
  END IF;
  IF NEW.verified_status IS DISTINCT FROM OLD.verified_status AND NEW.verified_status IN ('human_verified','disputed')
     AND (NEW.verified_by IS DISTINCT FROM app_current_user_id() OR NEW.verified_at IS NULL) THEN
    RAISE EXCEPTION 'review must be recorded with the reviewer and time: use app_review_fact()';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS product_facts_guard ON product_facts;
CREATE TRIGGER product_facts_guard BEFORE INSERT OR UPDATE ON product_facts
  FOR EACH ROW EXECUTE FUNCTION app_guard_product_fact();

-- Human review: verify as extracted, correct the value (the machine value is kept), or reject.
CREATE OR REPLACE FUNCTION app_review_fact(p_fact UUID, p_decision TEXT, p_value JSONB, p_note TEXT)
RETURNS VOID LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE f product_facts%ROWTYPE;
BEGIN
  IF NOT app_has_role('owner','admin','analyst') THEN RAISE EXCEPTION 'forbidden: owner, admin or analyst required'; END IF;
  SELECT * INTO f FROM product_facts WHERE id = p_fact AND organization_id = app_current_org_id() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'fact not found'; END IF;
  IF p_decision = 'verify' THEN
    UPDATE product_facts SET verified_status = 'human_verified', verified_by = app_current_user_id(), verified_at = now(), review_note = p_note
      WHERE id = p_fact;
  ELSIF p_decision = 'correct' THEN
    IF p_value IS NULL THEN RAISE EXCEPTION 'a corrected value is required'; END IF;
    UPDATE product_facts SET machine_value = coalesce(machine_value, fact_value), fact_value = p_value,
      verified_status = 'human_verified', verified_by = app_current_user_id(), verified_at = now(), review_note = p_note
      WHERE id = p_fact;
  ELSIF p_decision = 'reject' THEN
    IF coalesce(btrim(p_note), '') = '' THEN RAISE EXCEPTION 'a note is required to reject a fact'; END IF;
    UPDATE product_facts SET verified_status = 'disputed', verified_by = app_current_user_id(), verified_at = now(), review_note = p_note
      WHERE id = p_fact;
  ELSE
    RAISE EXCEPTION 'decision must be verify, correct or reject';
  END IF;
  INSERT INTO audit_events (organization_id, actor_user_id, action, object_type, object_id, details)
    VALUES (app_current_org_id(), app_current_user_id(), 'fact.' || p_decision, 'product_fact', p_fact,
            jsonb_build_object('key', f.fact_key, 'from', f.fact_value, 'to', coalesce(p_value, f.fact_value), 'note', p_note));
END $$;

-- Differences between the facts of two documents (e.g. two versions of the same KID).
CREATE OR REPLACE FUNCTION app_compare_document_facts(p_old UUID, p_new UUID)
RETURNS TABLE (fact_key TEXT, old_value JSONB, new_value JSONB, change TEXT)
LANGUAGE SQL STABLE SET search_path = public, pg_temp AS $$
  SELECT coalesce(o.fact_key, n.fact_key), o.fact_value, n.fact_value,
         CASE WHEN o.fact_key IS NULL THEN 'added'
              WHEN n.fact_key IS NULL THEN 'removed'
              WHEN o.fact_value = n.fact_value THEN 'unchanged'
              ELSE 'changed' END
  FROM (SELECT f.fact_key, f.fact_value FROM product_facts f WHERE f.source_document_id = p_old) o
  FULL OUTER JOIN (SELECT f.fact_key, f.fact_value FROM product_facts f WHERE f.source_document_id = p_new) n
    ON o.fact_key = n.fact_key
  ORDER BY 1
$$;

REVOKE EXECUTE ON FUNCTION app_check_extraction_scope(), app_guard_product_fact(),
  app_review_fact(UUID, TEXT, JSONB, TEXT), app_compare_document_facts(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_review_fact(UUID, TEXT, JSONB, TEXT), app_compare_document_facts(UUID, UUID) TO finance_desk_app;
