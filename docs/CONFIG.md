# Configuration

Every setting doctr8 needs comes from the environment — nothing is read from
a config file the app ships with, and no secret is committed to the repo.
Locally, both `backend/.env` and `frontend/.env.development` are gitignored
and loaded by convention (`dotenvy` in the backend; Vite's own `.env.*`
loading in the frontend); in staging and production, real values come from
AWS Secrets Manager (see "Staging and production" below), injected as
container environment variables — the application code never calls the
Secrets Manager API itself.

The backend validates every variable at startup (`backend/src/config.rs`,
`Config::from_env`) and refuses to boot with a clear `"X must be set"` or
`"X is invalid: ..."` error naming the exact variable, rather than failing
later with a confusing error once a request arrives.

## Backend

| Variable | Required | Default | What it's for |
|---|---|---|---|
| `DATABASE_URL` | yes | — | Postgres connection string the API runs as. In every environment this is a login role (e.g. `postgres`, or a dedicated `doctr8_migrator`-adjacent login) — never `doctr8_app` directly, since that role is `NOLOGIN`. Example: `postgres://postgres:CHANGE_ME@127.0.0.1:5432/doctr8` |
| `DATABASE_ROLE` | no | unset | If set, every pooled connection runs `SET ROLE` to it right after connecting. Set to `doctr8_app` so the login role above can still authenticate, while every query runs under `doctr8_app`'s row-level-security policies. Blank is treated as unset. |
| `DB_MAX_CONNECTIONS` | no | `10` | Pool size. |
| `MIGRATION_DATABASE_URL` | only for `doctr8-api migrate` | — | A superuser, or a role with `BYPASSRLS` + `CREATEROLE` (migration 0001 creates `doctr8_app` itself). Not used by the normal server process. |
| `JWT_SECRET` | yes | — | Signs and verifies access tokens. At least 32 bytes. Rotating it alone signs everyone out immediately — see `JWT_SECRET_PREVIOUS` to avoid that. Example: output of `openssl rand -base64 48`. |
| `JWT_SECRET_PREVIOUS` | no | unset | The key `JWT_SECRET` is replacing, during a rotation window. Tokens already issued under it keep verifying (new tokens always sign with `JWT_SECRET`) until they expire naturally. Drop this variable once `ACCESS_TOKEN_TTL_SECS` has passed since the rotation deployed. Must also be at least 32 bytes if set; blank is treated as unset. |
| `FIELD_ENCRYPTION_KEY` | yes | — | Encrypts ID/passport numbers at rest (AES-256-GCM) and derives the keyed hash they're searched and deduplicated by — see `docs/SECURITY-REVIEW.md`'s POPIA section. Base64 of exactly 32 raw bytes. Example: `openssl rand -base64 32`. Unlike `JWT_SECRET` there is no "previous key" fallback: this data doesn't expire on its own, so rotating the key means re-encrypting every existing row first. |
| `JWT_ISSUER` | no | `doctr8` | The `iss`/`aud` claim checked on every token; mostly relevant if you ever run more than one API audience. |
| `ACCESS_TOKEN_TTL_SECS` | no | `600` (10 min) | Access token lifetime. |
| `REFRESH_TOKEN_TTL_SECS` | no | `1209600` (14 days) | Refresh token lifetime (a random 256-bit token, hashed at rest — not a JWT, so it's unaffected by JWT key rotation). |
| `SESSION_TTL_SECS` | no | `2592000` (30 days) | Absolute session lifetime; refreshing never extends past this. |
| `COOKIE_SECURE` | no | `true` | `Secure` flag on the refresh-token cookie. Set `false` only for local plain-HTTP dev — staging and production are always HTTPS, so this must stay `true` there. |
| `LOGIN_RATE_LIMIT_MAX_FAILURES` | no | `10` | Failed sign-in attempts allowed for one (client IP, email) pair within the window below, before `/auth/login` returns 429 for that pair. Counts failures only — a correct password clears it immediately. Per-process: with several ECS tasks, the effective limit across the whole deployment is this value times the task count, not an exact global cap (see `common::rate_limit` and `docs/SECURITY-REVIEW.md`). |
| `LOGIN_RATE_LIMIT_WINDOW_SECS` | no | `900` (15 min) | The window `LOGIN_RATE_LIMIT_MAX_FAILURES` applies over. |
| `BIND_ADDR` | no | `0.0.0.0:3000` | Address/port the API listens on. |
| `RUST_LOG` | no | `info,doctr8_api=debug` | `tracing-subscriber` env filter. Logs are structured JSON in non-development environments — see `docs/RUNBOOK.md`/Stage 5. |
| `REMINDER_DISPATCH_TICK_SECS` | no | `60` | How often the appointment-reminder loop checks for due reminders. Lowered in the e2e harness only. |
| `RETENTION_REVIEW_TICK_SECS` | no | `86400` (1 day) | How often the retention review job scans for records past each practice's retention period (see `docs/SECURITY-REVIEW.md`'s POPIA section). Never deletes anything itself. Lowered in the e2e harness only. |
| `S3_ENDPOINT` | no | `http://127.0.0.1:9000` | Object storage endpoint for patient documents. Points at MinIO locally, at the real S3 endpoint (`https://s3.af-south-1.amazonaws.com`, or left unset so the AWS SDK's default resolution applies) in staging/production. |
| `S3_REGION` | no | `us-east-1` | Set to `af-south-1` in staging/production. |
| `S3_BUCKET` | no | `doctr8-documents` | Created on first use if it doesn't exist (`backend/src/common/storage.rs`); in staging/production this is Terraform-managed (Stage 3) and already exists, encrypted and versioned. |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | no (yes for MinIO) | `minioadmin` / `minioadmin` | In staging/production the task's IAM role grants S3 access directly — leave both unset so the AWS SDK's default credential chain (the ECS task role) is used instead of a long-lived key pair. |
| `S3_FORCE_PATH_STYLE` | no | `true` | MinIO needs path-style addressing (`endpoint/bucket/key`); real S3 doesn't. Set `false` in staging/production. |
| `S3_DOWNLOAD_TTL_SECS` | no | `300` | How long a generated document download link stays valid. |
| `APP_ENV` | only for `doctr8-api seed` | — | Must be exactly `development`; the seed command refuses to run otherwise so it can never touch a real deployment. |
| `TEST_DATABASE_URL` | only for e2e tests | — | Used by `backend/tests/e2e/*.sh`; dropped and recreated on every run, so its name must end in `_test`. |
| `SENTRY_DSN` | no | unset | Error tracking. No errors are reported if unset — fine for local dev and CI. Only `AppError::Internal` (unexpected 5xx) errors are ever reported, and only the same scrubbed fields already written to the structured logs (SQLSTATE/constraint/table for database errors; never a raw patient-bearing message) — see `backend/src/common/error.rs`. |

## Frontend

| Variable | Required | Default | What it's for |
|---|---|---|---|
| `DOCTR8_API_URL` | no | `http://127.0.0.1:3000` | Where the dev server / `vite preview` proxies `/api/*` (and the `/api/ws` WebSocket) to. The browser only ever talks to the frontend's own origin; see `vite.config.ts`. In the production container this is the backend's internal address (e.g. `http://backend:3000` in compose, or the backend ECS service's internal DNS name in AWS). |
| `PORT` | no | `4173` | Port the production container's `vite preview` listens on (`frontend/Dockerfile`). |
| `VITE_TWO_STEP_STUB` | no | unset (false) | Dev/test only: simulates two-step verification client-side until the API supports it for real. Committed in `.env.development`; never set this in staging or production. |
| `VITE_DEVTOOLS` | no | unset (shown) | Set to `false` to hide the TanStack devtools overlay; already `false` in the e2e harness. |
| `VITE_SENTRY_DSN` | no | unset | Error tracking, client-side only (not during server-side rendering). Patient-ID-shaped and email-shaped strings are stripped from every event before it's sent — see `src/lib/monitoring/sentry.ts`. |

## Staging and production

Neither environment reads secrets from environment variables set in plain
text anywhere in the Terraform/CI config (Stage 3/4). Instead, each ECS task
definition's container has a `secrets` block pulling specific keys out of one
AWS Secrets Manager secret per environment
(`doctr8/staging/app`, `doctr8/production/app`), which ECS resolves to real
environment variables at container start — the values never appear in the
Terraform state, the task definition, or a CI log. Non-secret configuration
(`S3_BUCKET`, `S3_REGION`, `BIND_ADDR`, …) is still passed as plain task-
definition environment variables, since none of it is sensitive.

See `docs/DEPLOY.md` for exactly which secret keys must exist in Secrets
Manager before the first deploy, and `infra/` (Stage 3) for how the task
definition wires them in.
