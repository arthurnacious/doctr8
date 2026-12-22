# Decisions

Running log of judgment calls made while working unattended, newest first.
Each entry: date, what was decided, why, and the alternative that was passed
over.

## 2026-12-22 — Scope for the claims/finance/CI task

**Decision:** This task (claims lifecycle, finance — remittances, payments,
debtors, cash-up, bank reconciliation, ledger reports, month-end close — and
CI) is, taken literally, several weeks of senior engineering work. Rather than
rushing every bullet to a thin, undertested finish, stages are built in the
order given, each to a real, tested standard, and work stops cleanly at a
stage boundary if the session ends before all of them are done. Nothing is
committed with failing tests. What is and isn't finished is reported honestly
in `docs/HANDOVER.md`, not glossed over.

**Why:** The brief itself says to make the most reasonable call and write it
down rather than stall, and explicitly asks for honesty about anything left
unfinished.

**Alternative considered:** Build every bullet shallowly (e.g. a cash-up
screen with no real variance handling, a bank reconciliation that doesn't
actually match lines) to show full breadth. Rejected: a stub that looks done
but isn't is worse than an honest gap, and the brief asks for tests on
everything new.

## 2026-12-22 — Claims: extracted into their own module, lifecycle expanded

**Decision:** `claims` previously lived entirely inside
`modules/billing/invoices` (a `claims` table, but no `claims/` module). Pulled
it out into `modules/billing/claims/` (dto/handler/service/repository), moved
`claim_paid` (called from `transactions::service` when a remittance or
payment lands) there too. Expanded `claims.status` from
`submitted/accepted/rejected/paid` to
`draft/ready/submitted/acknowledged/accepted/partly_paid/paid/rejected/reversed`,
with the allowed-transitions check still enforced by the existing DB trigger
(`app.claims_status`), which also still writes `claim_status_history` on
every change — that history table already existed and needed no redesign.

A claim is now auto-created as `draft` the moment an invoice with a medical
aid portion is posted (`invoices::service::post_invoice`, the one choke point
both direct invoicing and the clinical bill-a-visit path already go through),
so "a claim per finalised invoice" is literally true from creation, not just
from submission. `POST /claims/{id}/validate` runs the full pre-submission
check and moves `draft` → `ready` (or leaves it `draft` and reports every
issue at once). `POST /claims/{id}/submit` only works from `ready`, and
resubmission after a fix creates a new claim row (`resubmission_of` points at
the old one), rather than mutating the rejected one, so the old history is
never lost.

**Why:** Matches the existing module-per-domain convention, and the module
boundary around `invoices` was already thin on claims specifically.

**Alternative considered:** Keep claims inside `invoices` and just widen the
status enum. Rejected: the module would keep growing and the brief asks for
the standard four-file module shape.

## 2026-12-22 — Claims validation: added `medical_aid_memberships.valid_until`

**Decision:** The brief asks claim validation to catch "expired membership on
the service date", but `medical_aid_memberships` had no expiry field at all.
Added a nullable `valid_until date` (nullable = open-ended membership, the
common case). Validation flags a line only when `valid_until` is set and the
invoice's service date is after it.

**Why:** Needed for the check to mean anything; nullable keeps every existing
membership (no expiry recorded) passing exactly as before.

**Alternative considered:** Skip the check since no field existed. Rejected —
the brief lists it explicitly and the fix is small and additive.

## 2026-12-22 — Switch provider stub resolves synchronously, not on a delay

**Decision:** `SwitchProvider::submit` (the trait a real Healthbridge/
MediSwitch integration would implement) is called once per submission and
returns a `SwitchOutcome` (acknowledged, then immediately accepted / partly
paid / rejected with a reason) in the same request — not a background job
that flips the claim's status some time later. The outcome is picked
deterministically from the claimed amount's last two cents digits (`00` →
accepted in full, `50` → partly paid, `13` → rejected with a reason picked
from a small realistic set, anything else → accepted in full), documented on
the stub itself.

**Why:** A real switching house replies asynchronously (webhook or poll), but
modelling that now would mean a second dispatch loop and a wait-and-poll e2e
test for no real benefit yet, since there's nothing real on the other end.
Keeping it synchronous and deterministic makes every outcome reproducible in
a test by choosing a price, and the trait boundary (`submit` returns an
outcome) is exactly where a real async integration would plug in later: it
would call the same `claims::service` functions from a webhook handler
instead of inline.

**Alternative considered:** A background dispatch loop like the reminders
feature's (`reminders::service::run_reminder_dispatch_loop`). Rejected for
now as unnecessary complexity with nothing real to simulate asynchrony
*against*; noted here so it's an easy, deliberate upgrade later if a real
switching house is wired in.

## 2026-12-22 — Claims validation: authorisation threshold and modifier
mismatch, narrowed to what the schema actually supports

**Decision:** Two of the requested checks have no real rule encoded anywhere
in the system yet, so each was given one concrete, defensible meaning rather
than left vague:
- **Authorisation required but missing**: flagged when the invoice total is
  at or above R3,000 (300 000 cents) and `authorisation_number` is empty.
  This threshold is hardcoded (`claims::service::AUTH_REQUIRED_THRESHOLD_CENTS`)
  — a real practice would set this per scheme/plan, which needs its own
  settings screen; noted as a natural follow-up, not built now.
- **Modifier mismatches**: the schema has no "this modifier needs an
  assistant" flag, but the seeded modifier `0009` ("Assistant") is the one
  real case already implied by the data — flagged when a line carries `0009`
  with no `assistant_provider_id`, or has an assistant but not `0009`.

**Why:** Validating a rule that doesn't exist anywhere is worse than not
validating it; these are the one concrete interpretation of each bullet that
the current schema actually supports, kept narrow and named so they're easy
to find and widen later.

**Alternative considered:** A generic, configurable rule-engine for
authorisation thresholds and modifier compatibility. Rejected as significant
scope beyond a single stage, and over-engineering for two rules.

## 2026-12-22 — Flagged, not fixed: `reporting`'s nightly rollup silently
processes zero tenants under RLS

**Decision:** While building the booking reminders dispatch loop (previous
stage), found that `modules::reporting::service::run_nightly_rollup_loop`
(and its `all_tenant_ids` helper) lists tenants via a bare `pool.acquire()`
with no `app.tenant_id`/`app.user_id` set. The `tenants` table itself has RLS
policies that require that context, so under `DATABASE_ROLE=doctr8_app` (the
production-shaped role, enforced by the e2e harness but *not* by local dev's
default `.env`, which connects as the `postgres` superuser and bypasses RLS)
this query returns **zero rows**, so the nightly dashboard rollup silently
does nothing for every tenant. The same bug was fixed for the new booking
reminders dispatch loop, via a `SECURITY DEFINER` SQL function
(`app.all_tenant_ids()`) that bypasses RLS deliberately and only for that one
read. The reporting module's copy was left as-is.

**Why:** Out of scope for the booking task that found it; fixing someone
else's already-shipped feature as a drive-by risked scope creep in that
session. Recorded here so it surfaces to a human.

**This needs your attention:** this is a real, currently-shipping bug, not a
hypothetical — the dashboard's nightly numbers are silently stale in any
deployment that sets `DATABASE_ROLE` (i.e. anywhere RLS is actually
enforced). Recommend applying the same `SECURITY DEFINER` fix to
`reporting::repository::all_tenant_ids`.

## 2026-12-22 — A liability transfer doesn't itself settle a claim

**Decision:** Considered having a liability transfer (moving what the
medical aid still owes to the patient) also push the claim straight to
`paid` once nothing more is owed — mirroring what a remittance allocation
already does via `claims::service::claim_paid`. Tried it, then reverted it:
a liability transfer now only moves money; the claim's own status is left
alone. A claim can sit at `accepted`/`partly_paid` indefinitely after a
liability transfer zeroes out the medical aid's portion, with no automatic
or (currently) manual way to close it out.

**Why:** The brief's own Stage A2 wording lists "move unpaid amount to
patient (a liability move)" as one of several *distinct* claim-detail
actions alongside "write off" and "reverse" — framing it as a side action,
not as something that resolves the claim's lifecycle. Auto-progressing the
claim on a liability transfer also broke an existing, unrelated frontend
fixture/assertion (an invoice whose claim was expected to end at `accepted`
after a part-payment + co-payment transfer) for a behaviour the brief never
actually asked for.

**Alternative considered:** Keep the auto-progression (implemented once,
confirmed working). Rejected as unrequested scope with a real test-fixture
cost; flagged here as a real gap worth a deliberate decision in Stage A2 —
most likely an explicit "mark settled" action alongside the other three.

## 2026-12-22 — Flagged, not fixed: the whole backend disagrees with
`rustfmt`'s defaults

**Decision:** `cargo fmt --check` shows large diffs across essentially the
entire codebase, including files never touched by this task. Confirmed no
`rustfmt.toml`/`.rustfmt.toml` exists anywhere in the repo, so default
rustfmt settings (e.g. 100-column width) disagree with how the codebase has
actually been written throughout (wider lines, inline struct literals). Left
alone for this stage; new files this stage were written by hand in a style
visually consistent with the codebase's real conventions, not run through
`cargo fmt`.

**Why:** A blanket reformat of hundreds of pre-existing files is out of scope
for the claims stage and would bury the actual diff. This is squarely what
Stage C1 ("local checks" / `make check`) exists to confront directly: either
add a `rustfmt.toml` that matches the codebase's real style and reformat
once, deliberately, or decide the project doesn't want enforced formatting
at all.

**Alternative considered:** Run `cargo fmt` now as part of this stage's
cleanup. Rejected — it would touch files unrelated to claims, in the same
commit, making the real change hard to review.
