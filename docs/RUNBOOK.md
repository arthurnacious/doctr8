# Runbook

## Restore drill: restore last night's backup into a fresh database

Run this regularly (recommended: monthly, and after any change to the
migrations or backup configuration) so "we have backups" is a tested fact,
not an assumption.

### Locally (tested, scripted)

This is what `scripts/backup.sh` and `scripts/restore-backup.sh` do, and
exactly what was run to verify this drill while building it:

```bash
# 1. Back up a real local database.
./scripts/backup.sh "postgres://postgres:yourpassword@127.0.0.1:5432/doctr8" ./backups
# -> Backup written to ./backups/doctr8-20261230T233023Z.dump

# 2. Restore it into a FRESH database and check it.
./scripts/restore-backup.sh \
  ./backups/doctr8-20261230T233023Z.dump \
  "postgres://postgres:yourpassword@127.0.0.1:5432/postgres" \
  doctr8_restore_test
```

`restore-backup.sh` refuses to run unless the target database name ends in
`_restore_test` (same rule `tests/e2e/run.sh` uses for `_test`), drops and
recreates it, restores the dump with `pg_restore`, then checks:

- at least one migration is recorded as applied, and none as failed
  (`_sqlx_migrations`);
- the core tables (`tenants`, `users`, `persons`, `patients`) exist and have
  rows.

A real run against this repo's own local dev database restored 10 tenants,
380 users, 2,327 persons and 2,327 patients and passed every check. Drop the
restored database afterwards (`DROP DATABASE doctr8_restore_test`) — it's
disposable, created fresh by the script every time.

### In staging or production (RDS)

RDS takes the actual nightly backups (`infra/modules/database` —
automated backups, 35-day retention, point-in-time recovery). There is no
`pg_dump` file to hand for these; you restore a snapshot (or a
point-in-time) to a **new** RDS instance, never in place over the one
that's running:

```bash
# Option A: restore the latest automated backup to a specific point in time.
aws rds restore-db-instance-to-point-in-time \
  --source-db-instance-identifier doctr8-production \
  --target-db-instance-identifier doctr8-production-restore-test \
  --restore-time "2026-12-30T02:00:00Z" \
  --db-subnet-group-name doctr8-production \
  --vpc-security-group-ids <the database security group id — module.database.security_group_id>

# Option B: restore from a specific named snapshot instead.
aws rds restore-db-instance-from-db-snapshot \
  --db-instance-identifier doctr8-production-restore-test \
  --db-snapshot-identifier <snapshot id, from `aws rds describe-db-snapshots`> \
  --db-subnet-group-name doctr8-production \
  --vpc-security-group-ids <the database security group id>

# Wait for it to come up (several minutes):
aws rds wait db-instance-available --db-instance-identifier doctr8-production-restore-test

# Get its endpoint, then check it the same way the local drill does —
# easiest from a bastion/task with network access to the private subnet, or
# temporarily via the migrate task definition's own container:
aws rds describe-db-instances --db-instance-identifier doctr8-production-restore-test \
  --query 'DBInstances[0].Endpoint.Address' --output text
```

Once you've confirmed it (row counts, `_sqlx_migrations`, same checks as
`restore-backup.sh` runs locally), **delete the restored instance** — it's
a drill, not a second production database:

```bash
aws rds delete-db-instance --db-instance-identifier doctr8-production-restore-test \
  --skip-final-snapshot
```

## Rollback a bad deploy

One command, no rebuild, no re-running migrations (every migration is
required to be backwards compatible — see `docs/MIGRATIONS.md` — so this is
always safe):

```bash
AWS_REGION=af-south-1 ECS_CLUSTER=doctr8-staging ./scripts/ecs-rollback-service.sh backend
```

Or trigger the `Rollback` GitHub Actions workflow (`workflow_dispatch`) —
pick the environment and service, leave the revision blank to go back one
step. See `.github/workflows/rollback.yml`.

## Alerts

Uptime/health alarms (ALB target-group health for the backend — which also
covers the `/api/ws` WebSocket upgrade, served by the same containers — and
for the frontend; RDS CPU, free storage and connection count; RDS failure/
failover/recovery events) publish to an SNS topic,
`doctr8-<environment>-alerts` (Terraform output `alerts_topic_arn`). Add an
email subscriber by setting `alert_email` in `terraform.tfvars` and
re-applying, or subscribe additional endpoints (Slack via AWS Chatbot,
PagerDuty, etc.) directly in the SNS console.
