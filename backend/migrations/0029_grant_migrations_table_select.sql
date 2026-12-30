-- The /ready endpoint (backend/src/common/health.rs) confirms this instance
-- is fully migrated by counting successful rows in sqlx's own bookkeeping
-- table. That table is created by sqlx itself, not by any migration, so it
-- was never covered by migration 0001's per-table grants to doctr8_app —
-- discovered by actually running /ready against doctr8_app locally, not by
-- inspection.
GRANT SELECT ON _sqlx_migrations TO doctr8_app;
