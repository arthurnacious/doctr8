-- POPIA data subject requests, processing restriction and retention
-- (docs/SECURITY-REVIEW.md). See docs/DECISIONS.md for the reasoning
-- behind "restrict processing" meaning a flag the app respects, not an
-- automatic delete.

-- -----------------------------------------------------------------------------
-- Data subject requests: export, correction, deletion.
-- -----------------------------------------------------------------------------

CREATE TABLE data_subject_requests (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid        NOT NULL DEFAULT app.current_tenant_id()
                            REFERENCES tenants (id) ON DELETE RESTRICT,
  person_id     uuid        NOT NULL REFERENCES persons (id) ON DELETE RESTRICT,
  request_type  text        NOT NULL CHECK (request_type IN ('export', 'correction', 'deletion')),
  status        text        NOT NULL DEFAULT 'open'
                            CHECK (status IN ('open', 'in_progress', 'completed', 'rejected')),
  -- What the person asked for (correction) or why (deletion); never the
  -- export's contents, which are generated on demand and never stored here.
  notes         text        CHECK (length(notes) <= 4000),
  resolution    text        CHECK (length(resolution) <= 4000),
  requested_by  uuid        REFERENCES users (id) ON DELETE SET NULL,
  requested_at  timestamptz NOT NULL DEFAULT now(),
  resolved_by   uuid        REFERENCES users (id) ON DELETE SET NULL,
  resolved_at   timestamptz,
  CONSTRAINT data_subject_requests_resolved_pair_check
    CHECK ((status IN ('completed', 'rejected')) = (resolved_at IS NOT NULL))
);

CREATE INDEX data_subject_requests_person_idx
  ON data_subject_requests (tenant_id, person_id, requested_at DESC);

ALTER TABLE data_subject_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_subject_requests FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON data_subject_requests
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

-- No `updated_at`/touch trigger: `requested_at` and `resolved_at` already
-- say everything about when this row changed.
GRANT SELECT, INSERT ON data_subject_requests TO doctr8_app;
GRANT UPDATE (status, resolution, resolved_by, resolved_at) ON data_subject_requests TO doctr8_app;

-- -----------------------------------------------------------------------------
-- Processing restriction: set the moment a deletion request is recorded.
-- Checked by the write paths that represent "active processing" of a
-- person's data (persons::service::replace, encounters::service::start);
-- reads (including the export itself) are never blocked by it.
-- -----------------------------------------------------------------------------

ALTER TABLE persons ADD COLUMN processing_restricted_at timestamptz;
GRANT UPDATE (processing_restricted_at) ON persons TO doctr8_app;

-- -----------------------------------------------------------------------------
-- Retention: a period per practice, and a table the review job writes to.
-- -----------------------------------------------------------------------------

-- HPCSA guidance is a 6-year minimum for adult patient records (longer for
-- minors, which this single practice-wide setting deliberately doesn't
-- special-case yet — see docs/SECURITY-REVIEW.md's retention section).
ALTER TABLE tenants ADD COLUMN retention_months integer NOT NULL DEFAULT 72
  CHECK (retention_months > 0);
GRANT UPDATE (retention_months) ON tenants TO doctr8_app;

CREATE TABLE retention_flags (
  id              uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       uuid        NOT NULL DEFAULT app.current_tenant_id()
                              REFERENCES tenants (id) ON DELETE RESTRICT,
  person_id       uuid        NOT NULL REFERENCES persons (id) ON DELETE RESTRICT,
  -- The activity the flag is based on (most recent encounter, or account
  -- creation if they never had one) — shown to whoever reviews the flag.
  last_activity_at timestamptz NOT NULL,
  flagged_at      timestamptz NOT NULL DEFAULT now(),
  reviewed_at     timestamptz,
  reviewed_by     uuid        REFERENCES users (id) ON DELETE SET NULL,
  -- What review decided: kept (still needed), extended (retention period
  -- doesn't apply, e.g. a legal hold) or a deletion request was raised.
  decision        text        CHECK (decision IN ('kept', 'extended', 'deletion_requested')),
  UNIQUE (tenant_id, person_id)
);

ALTER TABLE retention_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE retention_flags FORCE  ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON retention_flags
  USING (tenant_id = app.current_tenant_id()) WITH CHECK (tenant_id = app.current_tenant_id());

GRANT SELECT, INSERT ON retention_flags TO doctr8_app;
GRANT UPDATE (reviewed_at, reviewed_by, decision) ON retention_flags TO doctr8_app;
