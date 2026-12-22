-- =============================================================================
-- doctr8 — claims: full lifecycle, validation, switching
--
-- A claim is now auto-created as 'draft' the moment an invoice with a
-- medical aid portion is posted (see invoices::service::post_invoice), so
-- there's one per finalised invoice from the start, not only once
-- submitted. Lifecycle:
--
--   draft --(validate, passes)--> ready --(submit)--> submitted
--     --(switch ack)--> acknowledged
--     --(switch response)--> accepted | partly_paid | rejected
--   accepted/partly_paid --(scheme pays the rest)--> paid
--   any non-terminal status --(reverse)--> reversed
--
-- 'rejected' and 'reversed' are terminal for that claim row; resubmitting
-- after a fix creates a NEW claim (claims.resubmission_of), so the old
-- claim and its status history are never overwritten.
--
-- claim_lines carries the scheme's response per invoice line (status,
-- reason code/text, amount paid) once a response lands.
-- =============================================================================

DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'Run migrations as a superuser or a BYPASSRLS role';
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- Membership expiry (needed for "expired membership on the service date")
-- -----------------------------------------------------------------------------

ALTER TABLE medical_aid_memberships ADD COLUMN valid_until date;

-- -----------------------------------------------------------------------------
-- Claims: wider status set, resubmission chain, switch reference
-- -----------------------------------------------------------------------------

ALTER TABLE claims DROP CONSTRAINT claims_status_check;
ALTER TABLE claims ALTER COLUMN status SET DEFAULT 'draft';
ALTER TABLE claims ADD CONSTRAINT claims_status_check CHECK (status IN (
  'draft', 'ready', 'submitted', 'acknowledged', 'accepted', 'partly_paid', 'paid', 'rejected', 'reversed'
));

ALTER TABLE claims ADD COLUMN resubmission_of uuid;
ALTER TABLE claims ADD COLUMN switch_reference text;
ALTER TABLE claims ADD COLUMN validated_at timestamptz;
ALTER TABLE claims ADD CONSTRAINT claims_resubmission_fk
  FOREIGN KEY (tenant_id, resubmission_of) REFERENCES claims (tenant_id, id);

-- A draft/ready claim hasn't been submitted yet, so this is now set when it
-- moves to 'submitted', not at creation. A claim can also be reversed
-- straight from draft/ready, before it was ever submitted.
ALTER TABLE claims ALTER COLUMN submitted_date DROP NOT NULL;
ALTER TABLE claims ADD CONSTRAINT claims_submitted_date_check
  CHECK (status IN ('draft', 'ready', 'reversed') OR submitted_date IS NOT NULL);

-- A claim is only "open" (blocking a new one for the same invoice) once it's
-- been rejected or reversed does a resubmission become possible.
DROP INDEX claims_open_uq;
CREATE UNIQUE INDEX claims_open_uq ON claims (tenant_id, invoice_id)
  WHERE status NOT IN ('rejected', 'reversed');

CREATE OR REPLACE FUNCTION app.claims_status() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION USING ERRCODE = 'D8301', MESSAGE = 'A new claim starts as draft';
    END IF;
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
         (OLD.status = 'draft'        AND NEW.status IN ('ready', 'reversed'))
      OR (OLD.status = 'ready'        AND NEW.status IN ('draft', 'submitted', 'reversed'))
      OR (OLD.status = 'submitted'    AND NEW.status IN ('acknowledged', 'rejected', 'reversed'))
      OR (OLD.status = 'acknowledged' AND NEW.status IN ('accepted', 'partly_paid', 'rejected', 'reversed'))
      OR (OLD.status = 'accepted'     AND NEW.status IN ('paid', 'partly_paid', 'reversed'))
      OR (OLD.status = 'partly_paid'  AND NEW.status IN ('paid', 'reversed'))
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'D8301',
        MESSAGE = format('A claim can''t go from %s to %s', OLD.status, NEW.status);
    END IF;
  ELSE
    RETURN NEW;
  END IF;
  INSERT INTO claim_status_history (tenant_id, claim_id, status, reason, changed_by)
  VALUES (NEW.tenant_id, NEW.id, NEW.status, NEW.status_reason, app.current_user_id());
  RETURN NEW;
END
$$;

GRANT UPDATE (resubmission_of, switch_reference, validated_at, submitted_date) ON claims TO doctr8_app;

-- -----------------------------------------------------------------------------
-- Claim lines: the scheme's response per invoice line
-- -----------------------------------------------------------------------------

CREATE TABLE claim_lines (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid        NOT NULL DEFAULT app.current_tenant_id()
                              REFERENCES tenants (id) ON DELETE RESTRICT,
  claim_id        uuid        NOT NULL,
  invoice_line_id uuid        NOT NULL,
  status          text        NOT NULL DEFAULT 'pending'
                              CHECK (status IN ('pending', 'accepted', 'rejected', 'partly_paid', 'paid')),
  reason_code     text,
  reason_text     text,
  paid_cents      bigint      CHECK (paid_cents IS NULL OR paid_cents >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CONSTRAINT claim_lines_uq UNIQUE (tenant_id, claim_id, invoice_line_id),
  FOREIGN KEY (tenant_id, claim_id) REFERENCES claims (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_line_id) REFERENCES invoice_lines (tenant_id, id)
);

CREATE INDEX claim_lines_claim_idx ON claim_lines (tenant_id, claim_id);

CREATE TRIGGER claim_lines_touch BEFORE UPDATE ON claim_lines
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE claim_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE claim_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON claim_lines
  USING (tenant_id = app.current_tenant_id())
  WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON claim_lines TO doctr8_app;
GRANT UPDATE (status, reason_code, reason_text, paid_cents) ON claim_lines TO doctr8_app;
