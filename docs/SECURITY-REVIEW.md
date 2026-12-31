# Security review

A line-by-line review of doctr8's authentication, authorization, input
handling, transport, secrets, logging and infrastructure, as it stood on
2026-12-31 (`main` at `4c19a46`, after the deployability work). Each finding
names the file(s) it was found in. Severities: **Critical** (exploitable now,
fix before anything real goes near it), **High** (a real gap, fix soon),
**Medium** (worth doing, not urgent), **Low** (hardening, not a vulnerability).

Fixes for Critical/High findings are in `fix(security): address review
findings` (Stage 2); what's deliberately left for later is listed under each
finding with a recommendation.

## Summary table

| # | Finding | Severity | Status |
|---|---|---|---|
| 1 | Frontend prod server runs `vite preview` on a `vite` version with a known RCE | Critical | Fixed (Stage 2): upgraded; architecture caveat remains, see below |
| 2 | No security response headers (HSTS, CSP, X-Frame-Options, nosniff, Referrer-Policy) | High | Fixed (Stage 2) |
| 3 | No rate limiting or lockout on login, refresh or 2FA endpoints | High | Fixed (Stage 2) |
| 4 | `ws` and `js-yaml` (frontend prod deps): known high-severity DoS CVEs | High | Fixed (Stage 2): upgraded |
| 5 | Two-step verification has no backend; only a disclosed, disabled-by-default frontend stub exists | High | Not fixed — recommendation below |
| 6 | RDS security group allows all egress (`0.0.0.0/0`) | Medium | Fixed (Stage 2): removed |
| 7 | Access token lifetime relies on config default only, not enforced as a ceiling | Low | Recommendation below |
| 8 | Viewing or downloading a patient's documents isn't recorded in the access log, unlike the clinical modules | Low | Not fixed (Stage 3) — recommendation below |

Everything else reviewed below was **found correct and is not a finding** —
documented anyway because the task asked for each area to be covered, not
just the problems.

---

## Authentication

### Password hashing — verified secure

`backend/src/common/password.rs:14-48`. Argon2id (not Argon2i/d), random salt
per hash (`SaltString::generate(&mut OsRng)`), a 12-char minimum enforced at
compile time (`password.rs:107`, `const _: () = assert!(...)`). `verify()`
always runs a full Argon2 verification even for an unknown email, against a
fixed dummy hash (`password.rs:22-35,45-48`), so response timing doesn't
distinguish "no such account" from "wrong password" — the login handler
returns the identical `AppError::InvalidCredentials` for both plus a disabled
account (`auth/service.rs:63-68`). Tested: `hash_then_verify`,
`hashes_are_salted`, `missing_hash_never_verifies`,
`corrupt_stored_hash_is_an_error_not_a_match`.

### Two-step verification — **High: not implemented server-side**

`frontend/src/lib/auth/stubs.ts:1-18` is explicit about this itself:

> DEVELOPMENT STUB: TWO-STEP VERIFICATION. This is NOT security... Replace
> with the endpoints listed in `frontend/README.md` and delete this file.

The stub only activates when `VITE_TWO_STEP_STUB=true` is set
(`stubs.ts:20-21`), which is **not** set in `docker-compose.prod.yml`,
`frontend/Dockerfile`, or either deploy workflow — so the shipped build never
shows it and login today is password-only. There is no backend route, table,
or service for a second factor anywhere in `backend/src/modules/access/auth/`.

This is honestly disclosed and currently inert (not a false sense of
security), so it is not an active exploit today. It's rated High rather than
Critical for that reason, but it is a real gap for a system that will hold
clinical records: **not fixed in this stage** — building a real TOTP-based
second factor (enrolment, backup/recovery codes, a trusted-device cookie,
verification endpoint, recovery-code consumption) is a feature on the scale
of Stage 3's POPIA work, not a quick Stage 2 fix, and rushing it here risks
a half-tested auth path. **Recommendation:** build it as its own task before
onboarding real patients, reusing the frontend's existing `two-step.tsx`
screen and `SecondFactor` types, which were designed for exactly this.

### Refresh token rotation and reuse detection — verified secure

`backend/src/modules/access/auth/service.rs:113-156`. Refresh tokens are
256-bit random values (`new_refresh_token`, `service.rs:237-243`), never
stored raw (SHA-256 hash only, `service.rs:245-247`, tested at
`service.rs:309-324`). Every `refresh`/`switch_practice` call consumes the
presented token (`repo::consume_token`) and issues a new one
(`repo::link_replacement`). If an already-consumed token is presented again,
the **entire session** is revoked, not just the token
(`service.rs:122-132`), and the event is logged
(`tracing::warn!(... "refresh token reuse detected; session revoked")`) —
correct reuse-detection behaviour, not just rotation.

### Session expiry — verified, with one note

Session TTL defaults to 30 days, access-token TTL to 10 minutes
(`backend/src/config.rs:86-88`). Access tokens are short-lived and bear the
permission snapshot; the refresh token is the long-lived credential, and it's
opaque, hashed, rotated and revocable — so a 30-day session is a deliberate
"stay signed in" choice, not an oversight, and it's revoked immediately on
logout (`service.rs:103-111`) or reuse. **Low, not fixed:** nothing currently
caps `ACCESS_TOKEN_TTL_SECS` server-side if an operator sets it absurdly high
in an env var; `config.rs`'s validation checks it's `> 0` but not that it's
*reasonable*. Recommend clamping it (e.g. refuse to start above 1 hour)
alongside the next config change, not urgent enough to do now.

### Rate limiting and lockout — **High: absent entirely**

No crate for it in `backend/Cargo.toml` (checked for `governor`,
`tower-governor`, anything rate-limit-shaped — none present), no
failed-attempt counter in the `users`/`sessions` tables or anywhere in
`auth/repository.rs`, and no middleware in `main.rs`. `AuthService::login`
(`auth/service.rs:48-86`) will run Argon2 verification (slow, but
constant-time per attempt — not a *lockout*) for however many requests a
client sends. This applies equally to a future 2FA code-entry endpoint.
**Fixed in Stage 2** with an in-process sliding-window limiter per
`(email, IP)` pair on `/auth/login` and `/auth/refresh`.

---

## Authorization

### Permission checks on every endpoint — verified, with two correct exceptions

189 call sites across the modules use the `Require<perm::...>` extractor
(`backend/src/common/guard.rs`), which rejects with 401 before the handler
body runs if the caller lacks the permission or hasn't selected a practice
(`guard.rs:38-47`, tested at `guard.rs:63-112`). Of 42 module routers and 166
registered routes, exactly two handler files don't use `Require<>`, and both
are correct by design:

- `backend/src/modules/access/auth/handler.rs` — these *are* the
  pre-authentication endpoints (login, refresh, logout); there's no
  permission to require yet.
- `backend/src/modules/coding/handler.rs` — global ICD-10/tariff/NAPPI
  reference data, explicitly commented as such
  (`coding/handler.rs:12`, "Reference data: any member signed in to a
  practice may search it"). It still requires a valid `TenantUser` (a
  selected practice), just no specific permission — there's no patient or
  tenant-specific data in the response.

### Tenant isolation — verified at both layers

21 migrations carry `ENABLE ROW LEVEL SECURITY` plus a
`tenant_id = app.current_tenant_id()` policy (e.g.
`backend/migrations/0001_*.sql`, `tenant_isolation` policies on `roles`,
`role_permissions`, `memberships`, `membership_roles`, and equivalently
across billing/clinical/people tables). The application connects as
`doctr8_app`, a role with no bypass-RLS privilege, and every request sets the
session's tenant via `db::set_scope` before running any query
(`auth/service.rs:169,180`) — so isolation holds even if an application-layer
check were ever missed, not only "the API remembers to filter by tenant_id."

### WebSocket channels — verified secure

`backend/src/common/ws/session.rs:162-163`: every event delivered to a
connection is checked against **both** `event.tenant_id == self.tenant_id`
**and** the connection's permission set holding `event.kind.required_permission()`
— tested directly (`subscription_does_not_bypass_permissions`,
`session.rs:253-282`). The event bus itself also partitions subscribers by
tenant (`common/ws/bus.rs:79-87`), so this is defence in depth, not a single
point of failure. Auth happens before the subscription is created
(`common/ws/handler.rs:45-61`), with pre-auth supported via the `Authorization`
header where the client can set one, and a short timeout
(`handler.rs:34,48`, `AUTH_TIMEOUT`) for browser WebSocket clients that can't.

### File downloads — verified secure

`backend/src/modules/people/documents/service.rs:112-127`. `download_link`
re-checks tenant scope via `repo::find_active(&mut tx, actor.tenant_id, id)`
before issuing a presigned URL — a document ID from another tenant resolves
to `NotFound`, not the file. Object keys are tenant-prefixed at upload time
(`documents/{tenant_id}/{id}`, `service.rs:52`), so even the storage layer's
namespace is tenant-scoped, not just the metadata row.

**Finding (Low, found in Stage 3):** `documents::service::list` and
`download_link` are correctly tenant-scoped, but neither calls
`audit::record` the way the five clinical read methods that back
`GET /persons/{id}/access-log` do (`modules/compliance/access_log`,
added this stage). A patient's uploaded documents — lab results,
referral letters — are personal/health information too, and right now a
document list or download leaves no trace a practice owner could review.
Recommendation: add `"document.list_viewed"`/`"document.downloaded"`
audit entries the same way, and add those action names to
`access_log::repository::CLINICAL_VIEW_ACTIONS`.

### Reports — verified secure

Reporting endpoints sit behind `reports.view`/`reports.financial`
permissions (checked directly in the frontend's dashboard gating,
`frontend/src/routes/_app/index.tsx`, and server-side via the same
`Require<>` pattern as every other module) and all underlying queries run
tenant-scoped through the same RLS-backed connection.

---

## Input handling

### SQL injection — verified secure

Every data-touching call site in `backend/src/modules/**/repository.rs` goes
through `sqlx::query`/`sqlx::query_as` with bind parameters (`$1`, `$2`, ...)
— grepped across the whole backend for any `format!`/string-concatenation
feeding into a query string; none found. The two compile-time-checked
`query!`/`query_as!` sites (`backend/src/modules/booking/reminders/repository.rs`)
are parameterized the same way.

### File uploads — verified secure

`backend/src/modules/people/documents/dto.rs:80-114`. Real content sniffing
via `infer::get(&self.bytes)` against an allow-list of four MIME types
(`ALLOWED_MIME`, `dto.rs:17`) — the client's `Content-Type` header and the
filename extension are never trusted (tested directly:
`rejects_an_unknown_type_even_with_a_pdf_name`, `dto.rs:168-174`, a text file
renamed `fake.pdf` is rejected). Size capped at 20 MB
(`MAX_SIZE_BYTES`, tested at `rejects_oversized_files`). `DocumentUpload`
derives no `Debug` so bytes/filename never end up in a log line by accident
(`dto.rs:1-2`).

### Unsafe HTML rendering — verified secure

No `dangerouslySetInnerHTML`, no `innerHTML` assignment, and no
`v-html`-equivalent anywhere in `frontend/src` (grepped the whole tree). All
patient-entered text (names, notes, letter bodies) renders through React's
normal JSX text nodes, which escape by default.

---

## Transport and headers

### Secure cookie flags — verified secure

`backend/src/modules/access/auth/handler.rs:83-90`. The refresh-token cookie
is `HttpOnly` (no JS access), `SameSite=Strict` (never sent cross-site, so
CSRF against it isn't meaningfully possible), and `Secure` whenever
`COOKIE_SECURE` is true — which is the production default
(`docs/CONFIG.md`), only ever false for local HTTP dev. Tested directly
(`handler.rs:105-107`) including the dev-mode case
(`handler.rs:116`, `cookie_secure: false` ⇒ `secure() == Some(false)`).

### HSTS, CSP, and other response headers — **High: absent**

`backend/src/main.rs:190-192` applies exactly one layer, `TraceLayer`. There
is no `Strict-Transport-Security`, `Content-Security-Policy`,
`X-Content-Type-Options`, `X-Frame-Options`, or `Referrer-Policy` header on
any response, anywhere. The frontend had nothing either.

**Fixed in Stage 2**, on both sides, since they need different policies:

- **API** (`backend/src/common/security_headers.rs`): a `SetResponseHeaderLayer`
  stack applied outermost in `main.rs`, so it covers error responses too
  (tested: `security_headers.rs`'s `applies_equally_to_error_responses`).
  Since this API serves no HTML at all, its CSP is `default-src 'none'` —
  maximally strict, nothing here is ever meant to be rendered by a browser.
- **Frontend** (`frontend/vite.config.ts`): a `script-src 'self' 'unsafe-inline'`
  CSP, not stricter, for a concrete reason found while testing this fix —
  every SSR page ships several bare `<script>` tags carrying per-request
  hydration/streaming data (confirmed by curling a built `vite preview` page
  and grepping its `<script>` tags). Their content differs per request, so
  neither a nonce (TanStack Start's SSR renderer has no hook to stamp one
  onto its own inline scripts) nor a static hash applies without forking the
  framework's rendering — documented in `vite.config.ts` and
  `docs/DECISIONS.md`. The rest of the policy still does real work: no
  cross-origin script/object loading, no framing (`frame-ancestors 'none'`),
  no foreign form targets (`form-action 'self'`).
  **Recommendation:** revisit once TanStack Start exposes a nonce hook for
  its own hydration scripts, or if SSR streaming is ever dropped in favor
  of a fully client-rendered shell (which would make a strict nonce-free
  `script-src 'self'` possible).
- A second subtlety found testing this: Vite's own `server.headers`/
  `preview.headers` config only reaches requests *Vite's own* middleware
  answers (static assets) — the TanStack Start plugin's SSR handler fully
  owns the response for every page route and never reaches that step. A
  page route got none of the configured headers; only a static asset did.
  Fixed by setting headers from a small plugin ordered *before*
  `tanstackStart()` in the plugins array instead (`vite.config.ts`,
  `securityHeadersPlugin`) — Node only flushes headers at the first
  `write`/`end`, so a middleware earlier in the chain can queue them and
  calling `next()` lets them ride along on whatever the SSR handler
  eventually sends.
- Tested end to end against the real built app, not just the header-setting
  code in isolation (`frontend/e2e/security-headers.spec.ts`): one check
  navigates a real page route and asserts the frontend's headers are
  present there specifically (the exact case that was silently broken),
  the other hits the API's `/health` directly and asserts its stricter,
  `default-src 'none'` policy.

### CORS — verified by design, not by a CORS layer

There is no `tower_http::cors` layer, and no CORS crate configured at all.
This is deliberate, not an oversight: the frontend never calls the API
cross-origin. In dev, Vite proxies `/api/*` to the backend on the *same*
origin the browser sees (`frontend/vite.config.ts:11-26`, with an explicit
comment: "the API needs no CORS"). In production, the ALB routes by path on
one domain (`infra/modules/platform/main.tf`, `aws_lb_listener_rule.api`
matching `/api/*`, everything else to the frontend) — so the browser only
ever talks to one origin there too. The practical effect of no CORS layer is
fail-closed: a browser on a *different* origin gets no
`Access-Control-Allow-Origin` header and is blocked by the browser itself,
same as if CORS were explicitly denied.
**Low, not fixed:** if a non-browser or third-origin client (a mobile app,
an embed, a partner integration) is ever added, it will need an explicit
CORS allow-list at that point — there's nothing to configure today because
nothing needs it.

### TLS — verified at the infrastructure layer

`infra/modules/platform/main.tf`: the ALB's only listener is `:443` with an
ACM certificate (`aws_lb_listener.https`); `:80` exists solely to 301-redirect
to `:443` (`aws_lb_listener.http_redirect`). Nothing serves plaintext HTTP to
the internet in either environment.

---

## Secrets and dependencies

### Secrets in the repo — verified clean

No secret-shaped strings found in the working tree or `git log -p` (grepped
for common patterns: AWS keys, private key headers, connection strings with
embedded passwords). `.gitignore` excludes `.env`; `backend/.env.example`
and `docs/CONFIG.md` document every variable with a placeholder, never a
real value. The `secrets` CI job (`gitleaks/gitleaks-action@v2`,
`.github/workflows/ci.yml`) scans every push, though — as already flagged
in `docs/HANDOVER.md` — it hasn't had a real run yet since nothing's been
pushed to GitHub. Re-verify on the first real CI run.

### Dependency audits

**Backend:** `cargo-audit` isn't installed in this sandbox, so it couldn't be
run directly here; the `audit` CI job (`rustsec/audit-check@v2`) exists and
will run on the first real push — also flagged previously as unverified.

**Frontend:** ran `npm audit` directly. 13 known vulnerabilities overall (7
moderate, 4 high, 2 critical), but almost all of them are in build-time-only
tooling (`eslint`/`typescript-eslint`/`vite`'s plugin chain, `parse5` via a
dev dependency) that never ships to a user's browser. Restricting to
`--omit=dev` (what actually runs in the built, deployed app) narrows it to
three real findings, all addressed in Stage 2:

- **Critical** — `vite` (GHSA-p4f5-76q4-ffq7): see the top finding above.
- **High** — `ws` (five separate DoS advisories: unbounded pong responses,
  retained buffers, a frame-parsing `TypeError`, decompression-limit bypass,
  event-loop blocking). Pulled in transitively; not called directly by
  doctr8's own code, but still present in the deployed `node_modules`.
- **High** — `js-yaml` (GHSA-2xrw-5p2q-h55j, uncontrolled resource
  consumption). Also transitive.

---

## Logging

### No patient data in logs — verified, with an existing test strengthened last stage

`backend/tests/e2e/run.sh` already runs the whole e2e suite with debug-level
logging and then greps the captured output for three things: the seeded test
patients' actual names/IDs, a generic 13-digit-ID-number-shaped pattern, and
a generic email pattern (`run.sh`, the `PASS no personal details, ID numbers
or emails in N lines of debug log` check, added in the deploy-infra stage).
This already satisfies the task's "add a test that checks log output for ID
numbers, names and emails" — it isn't a new test built for this review, but
it directly covers it and was re-run to confirm it still passes against the
current code: **PASS**, 9,320+ lines.

Structured JSON logs carry `request_id` and `tenant_id`
(`backend/src/main.rs:181-188`) and nothing else identifying — no `user_id`,
no patient fields, by design.

### Sentry — verified, scrubbed before send

Backend: only `AppError::Internal` variants are ever reported to Sentry
(not validation errors, not "not found," which could carry a patient's name
in the error message) — same scrubbed shape as what's logged. Frontend:
scrubbing runs in Sentry's `beforeSend` hook before anything leaves the
browser. Both were built and smoke-tested in the deploy-infra stage.

---

## Infrastructure

### Public exposure — verified correct

`infra/modules/network/main.tf:121-134`: the ALB's security group accepts
`:443` from `0.0.0.0/0` (the intended public entry point) and nothing else.
`infra/modules/network/main.tf:148-163`: the ECS tasks' security group
accepts traffic **only** from the ALB's security group
(`security_groups = [aws_security_group.alb.id]`), on any port — meaning
backend and frontend containers are unreachable directly from the internet,
only through the load balancer.

### Database exposure — verified correct, one Medium finding

`infra/modules/database/main.tf:36-51`. Ingress is restricted to
`var.allowed_security_group_ids` (the ECS tasks' security group) on `5432`
only — not `0.0.0.0/0`. **Medium, fixed in Stage 2:** egress was
`0.0.0.0/0` on all ports/protocols (`db_egress`, `main.tf:46-51`) — RDS
doesn't need general outbound internet access, so this was tightened to deny
all egress (RDS makes no outbound connections of its own; AWS-internal
calls like Secrets Manager rotation happen outside the instance's own
network path).

### Encryption — verified correct

RDS: `storage_encrypted = true`, backups kept 35 days, Multi-AZ gated on
`var.environment == "production"` (`infra/modules/database/main.tf`). S3:
SSE with a KMS key by default (`infra/modules/storage/main.tf:22-27`),
versioning on (`main.tf:15-20`), and all four public-access-block flags set
(`block_public_acls`/`block_public_policy`/etc., `main.tf:35-38`).

### IAM — verified least-privilege

Grepped every `.tf` file for a wildcard `Resource = "*"` or
`Action = "*"` in an IAM policy document: none found. Task roles reference
specific ARNs (the one documents bucket, the one Secrets Manager secret)
rather than account-wide access.

---

## Pentest scope recommendation (for Stage 4)

Before any real patient data goes in, commission an external test scoped to:

1. **Authenticated, cross-tenant access** — two paying practices' accounts,
   systematically trying every endpoint (not just the obvious ones) with
   one practice's token against the other's resource IDs, including
   WebSocket subscriptions and presigned download URLs guessed or replayed
   after a document is deleted.
2. **The auth flow end to end** — password reset (if one exists by then),
   refresh token theft/replay against a real deployed instance (not just
   the unit test here), and the real two-step implementation once it's
   built (see the High finding above) — don't scope this against the
   current stub.
3. **File upload abuse** — polyglot files (valid PDF header + embedded
   script, valid image + PHP/JS payload), zip bombs, and the MIME
   allow-list bypass attempts the automated tests in this stage already
   cover, but a human attacker may find a sniffing edge case the `infer`
   crate doesn't.
4. **Infrastructure** — from the outside: port scan both environments'
   public IP ranges, confirm nothing but 443 answers; from a compromised
   ECS task's perspective (simulate via the task role's actual permissions):
   what else in the AWS account could that role reach.
5. **Session and token lifecycle under load** — confirm the rate limiting
   added in Stage 2 actually holds under a real distributed attempt, not
   just the single-process test it ships with.
6. **The new POPIA surface (Stage 3)** — the data-subject export endpoint
   (`GET /persons/{id}/export`) as an authenticated-but-undertested
   attack surface: confirm it can't be used to enumerate person IDs
   across a large range, confirm its ZIP generation can't be abused for
   a zip-bomb-style resource exhaustion on the server side (it only ever
   *writes* a ZIP here, but worth confirming), and confirm the processing
   restriction a deletion request sets is actually enforced everywhere it
   should be, not just the two call sites this stage added it to (see
   the open recommendation in `docs/DECISIONS.md`). Also worth a
   dedicated look: what actually happens to `FIELD_ENCRYPTION_KEY` in a
   compromised-container scenario (it's process memory only, never
   logged — confirm that holds under a real memory-dump attempt, not
   just code review).

Questions worth asking the firm up front: do they have healthcare/POPIA
engagement experience specifically (South African firms: MWR InfoSecurity,
Sensepost, Synthesis are worth asking); can they test against a seeded
staging environment with synthetic (not real) patient data; what's their
retest policy once findings are fixed.
