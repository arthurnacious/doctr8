# Migration rule: every migration must be backwards compatible

A deploy runs the `migrate` ECS task (new migrations applied) *before* the
`backend` service is updated to the new image (see
`.github/workflows/deploy-staging.yml`/`deploy-production.yml` and
`scripts/ecs-run-migration.sh`/`ecs-deploy-service.sh`). Between those two
steps, and for however long the backend's rolling deployment takes to
finish, **the previous release's code runs against the new schema**. If a
migration drops or renames anything the previous release still reads or
writes, requests fail for real users during every single deploy.

So: a migration must never make a change that the *currently running*
(about to be replaced) backend code can't tolerate. Concretely:

- **Never** drop a column or table in the same migration that stops using
  it. Stop reading/writing it in the application code first, ship that,
  then drop it in a later migration once nothing refers to it.
- **Never** rename a column or table directly (`ALTER ... RENAME`). Add the
  new one, backfill it, switch the application to it, ship that, then drop
  the old one in a later migration — the same two-step shape as above.
- **Never** add a `NOT NULL` column without a `DEFAULT`, to a table that
  already has rows, in a way that the old code's existing `INSERT`
  statements (which don't know about the new column) would violate. Add it
  nullable or with a default; tighten it later once the old code is gone.
- **Never** change a column's type in place if the old code's queries
  would stop compiling/binding against the new type (e.g. `TEXT` → `INT`).
  Add a new column, migrate the data, switch the code over, drop the old
  column later.
- Adding a new table, a new nullable/defaulted column, a new index, or a
  new `GRANT` (see `0029_grant_migrations_table_select.sql` for a real
  example already in this codebase) is always safe — those are the normal
  case.
- Index creation and heavy backfills should use `CREATE INDEX
  CONCURRENTLY` / batched updates on large tables so the migration task
  doesn't hold long locks against the database the current release is
  still serving traffic from.

This is the standard "expand/contract" pattern: expand the schema in one
release (additive only), ship the code that uses the new shape, then
contract (drop the old shape) in a later release once nothing depends on
it anymore. It costs an extra release for destructive changes, in
exchange for every deploy being safe to run while the service is live.

Migrations are append-only in this codebase (`sqlx::migrate!` tracks
applied migrations by checksum in `_sqlx_migrations` — editing an already
-applied migration file breaks every environment that already ran it).
Fix a mistake with a new migration, never by editing an old one.
