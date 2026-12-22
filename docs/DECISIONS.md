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

## 2026-12-22 — Claims queue tabs: how "needs attention" and "in progress" are defined

**Decision:** The practice-wide claims list (`/claims`) groups the nine claim
statuses into three tabs, since the schema has no way to tell "a draft claim
that's never been looked at" from "a draft claim that was validated, failed,
and is sitting unfixed" (both have `validated_at = NULL`):
- **Needs attention** — `draft`, `rejected`, `partly_paid` (something is
  blocking it or only part of it came back).
- **In progress** — `ready`, `submitted`, `acknowledged`, `accepted` (moving
  through the switch normally, nothing to do yet).
- **Paid** — `paid`.

`reversed` is excluded from all three tabs by default (it's a dead end, not
something to act on) but stays reachable via the Status filter dropdown,
which still offers all nine values plus `reversed`, and via a direct
`?status=reversed` link.

**Why:** these are the three questions staff actually ask of the queue
("what's stuck", "what's in flight", "what's done"), and partly-paid claims
need the same follow-up as rejected ones (chase the remainder), so they sit
together rather than under "in progress".

**How to apply:** picking a tab sets a *status set*, not a single value; the
Status dropdown, when used directly (including a deep link), overrides the
active tab and shows exactly that one status instead.

## 2026-12-22 — Batch submit is client-side only; no new backend endpoint

**Decision:** "Select ready claims and submit them together, with a summary
of what passed and failed" is implemented entirely in the frontend as
sequential calls to the existing single-claim `POST /claims/{id}/submit`
endpoint (which already re-validates as a safety net and returns a clear
error per claim), collected into a results list shown after the batch
finishes. No new batch endpoint was added on the backend.

**Why:** the existing endpoint already does everything a batch submit needs
per claim (validate, submit, or fail with a reason); a batch endpoint would
just be a loop over the same logic with extra transaction-boundary
complexity for no behavioural gain, and the brief's own stage split
(A1 = claims backend, A2 = claims screens) suggests this was meant to be a
frontend-only addition.

**Alternative considered:** A `POST /claims/batch-submit` endpoint taking a
list of ids, run server-side in one request. Rejected for now as unrequested
backend scope; worth revisiting only if practices routinely submit large
batches (tens+) where per-request latency starts to matter.

## 2026-12-22 — GET /claims extended with scheme, practitioner, date and age
filters

**Decision:** `ClaimsFilter` (backend) gained `scheme_id`, `practitioner_id`,
`from`/`to` (by invoice date, since a draft/ready claim has no
`submitted_date` yet) and `min_age`/`max_age` (the patient's current age in
whole years); the response changed from a bare `ClaimResponse` to a new
`ClaimListItem` that joins in the patient's name/DOB, the treating
practitioner's display name and the scheme's name, so the claims-list screen
can render and filter its table without a second request per row.

**Why:** Stage A2's own spec requires the practice-wide claims list to
filter by exactly these dimensions and show patient/scheme/practitioner on
each row; the join pattern mirrors `accounts::repository::find` (for the
scheme join) and `invoices::repository::search` (for the patient/provider
join and `ClaimListItem`'s row-struct-to-response-type shape), so nothing
new was invented here, only recombined.

## 2026-12-22 — `RemittanceSource` trait for ERA import, mirroring
`SwitchProvider`

**Decision:** A new `modules/billing/era` module owns electronic remittance
advice (ERA) import, separate from the existing `modules/billing/transactions`
module (which keeps handling manually-entered remittances, payments,
refunds, journals, transfers and reversals exactly as before). Import goes
through a `RemittanceSource` trait:

```rust
pub trait RemittanceSource: Send + Sync + 'static {
    fn remit(&self, reference: String, received_date: NaiveDate, claims: &[ClaimAwaitingPayment])
        -> impl std::future::Future<Output = anyhow::Result<EraRemittance>> + Send;
}
```

— a native `async fn` in the trait (no `async_trait`, no `dyn`), the exact
shape `claims::provider::SwitchProvider` already uses. `EraService` holds a
hardcoded `StubRemittanceSource` field (not generic, not boxed), again
mirroring `ClaimsService`'s hardcoded `StubSwitchProvider` field. The
service, not the trait, queries the practice's own open claims (status
`submitted`/`acknowledged`/`accepted`/`partly_paid` with medical-aid money
still due) and passes them in; the trait only has to turn "claims we're
owed on" into "what the scheme says it paid", so a real switching-house or
scheme-portal client slots in later without the service changing.

Matching a returned line to a claim and invoice tries, in order: (1) exact
`switch_reference`, (2) member number + a line's tariff code and service
date, (3) otherwise the line is inserted as `unmatched` in a new
`remittance_lines` table (migration `0024_remittance_import.sql`) for a
person to resolve by hand (`POST /era-lines/{id}/match` or `/ignore`).
Posting a matched line reuses `transactions::service::post` and
`claims::service::claim_paid` directly — the same two calls
`allocate_remittance` already makes for a manual remittance — so a claim
auto-matched by import progresses exactly like one paid by hand.

The stub (`StubRemittanceSource`) pays every open claim's remaining due in
full, except one whose cents end in 50 (short-paid, same convention
`claims::provider::StubSwitchProvider` uses for submission outcomes), and
always appends one extra line that matches nothing on file (member number
`UNKNOWN`) so a fresh practice sees the unmatched review queue working
without waiting for a genuine mismatch. That line carries real cents
(R50.00), counted in the remittance's `total_cents` like any other line —
not zero — because a line that didn't match a claim still represents money
the scheme actually paid; giving it zero would make it impossible to ever
manually allocate (the ledger's own balance check across a remittance's
lines would reject allocating money the remittance was never recorded as
having received).

**Why:** this is the same stub-behind-a-trait shape the brief asked for in
Stage A1 for switching houses, now asked for again for remittance feeds
("Healthbridge, MediSwitch" is named for both); reusing the pattern (and
the existing posting/claim-progression functions) keeps the two money-in
paths — manual entry and automated import — behaviourally identical from
the ledger's point of view, which matters for the balanced-books checks
planned in Stage B4.

**Alternative considered:** Folding ERA import into the existing
`transactions` module instead of a new `era` module. Rejected because
`transactions` is already a large, general-purpose ledger module; import,
matching and the review queue are a distinct concern (they decide *what* to
post, not how to post it) and read better as their own module that calls
into `transactions` and `claims`, the same relationship `claims` itself has
with `transactions`.

## 2026-12-22 — Practice-wide payments list added to `transactions`, not `era`

**Decision:** `GET /payments` (practice-wide, every `remittance` and
`patient_payment` transaction, newest first, filterable by date range,
method and account) was added to the existing `transactions` module rather
than the new `era` one, since it's a transactions-level query with nothing
ERA-specific about it. It joins `accounts`/`persons` for the guarantor's
name, `medical_aid_memberships`/`medical_schemes` for the scheme (remittance
rows only), and `users` for `captured_by_name` via the same
`LEFT JOIN users u ON u.id = t.created_by` pattern already used in
`clinical/notes/repository.rs` for `signed_by_name`. "Allocation status" is
exposed as raw `amount_cents`/`allocated_cents` (not a derived enum) so the
frontend can badge it however the Payments tab needs to — fully, partly, or
not allocated is a presentation decision, not a backend one.

**Why:** `transactions.created_by` and `remittances.created_by` were
already on the ledger tables; the only new work was the query and the join,
and it's needed for Stage B1's Payments tab regardless of what else that
screen ends up filtering by.

## 2026-12-22 — `GET /credit-balances` added for the Refunds tab

**Decision:** A small new endpoint, also in `transactions`, lists accounts
with unallocated patient credit (`sum(transaction_entries.amount_cents)
WHERE invoice_id IS NULL < 0`, grouped by account), biggest credit first.
It reuses `BalanceResponse`'s existing sign convention (negative =
credit) rather than inventing a positive "credit available" figure, so a
value from this endpoint means the same thing as the same field already
means on an account's own balance.

**Why:** the brief asks for "refunds and credit balances on accounts" as
one bullet; `POST /refunds` already existed, but there was no practice-wide
way to find *which* accounts have money to refund without opening each one
individually — this is the list the Refunds tab opens on.

## 2026-12-22 — Finance frontend: nav rule widened to `billing.view`

**Decision:** `/finance`'s nav rule was `anyOf: ['payments.manage',
'journals.manage']` (a leftover from the old placeholder page, which had no
view-only content). The new Remittances/Payments/Refunds tabs are mostly
read-only screens, so the rule became `anyOf: ['billing.view',
'payments.manage', 'journals.manage']`, matching how `/billing` and
`/claims` already gate on `billing.view`. Actions (import, manual match,
ignore, refund) stay hidden behind `useCan('payments.manage')` inside each
tab, same pattern as `InvoiceActions`.

**Why:** without this, a billing clerk with `billing.view` but not
`payments.manage` (the practice's "Billing viewer" role) couldn't see the
Payments list at all, which contradicts the brief's own description of the
page as having tabs for viewing, with specific actions gated separately.

## 2026-12-22 — Manual match reuses the patient-file account search, not a
new lookup

**Decision:** the "match this ERA line by hand" form searches accounts via
the existing `useAccountSearch` (built for "move a patient to another
file"), rather than a new account-by-number lookup. Typing a name or
membership number lists candidates; picking one loads that account's open
invoices (`useAccountInvoices`), filtered to ones the medical aid still
owes money on.

**Why:** there's no endpoint to resolve an account by its printed account
number, and adding one just for this form would duplicate search that
already exists and already returns the fields this form needs
(`account_id`, `account_no`, `membership_number`).

## 2026-12-22 — `finance.spec.ts` fixtures live in Practice B, on their own
medical scheme

**Decision:** the ERA import e2e test needed a medical-aid claim awaiting
payment; reusing `run.sh`'s shared "E2E Health" scheme on Practice A
turned out to catch a claim `statement.spec.ts` and `invoices.spec.ts`
already depend on (`NEW_CLAIM`, left with a small residual medical-aid
balance by the seed's own liability-transfer fixture) — the import paid it
off and changed those specs' totals. Fixed by adding a second, dedicated
scheme ("Finance Health", a global code table like the first) and running
the whole spec against Practice B instead of Practice A, so neither its
patients, its invoices, nor its claims can ever be counted by another spec.

**Why:** medical schemes aren't tenant-scoped (a global table, like
ICD-10 codes), so a second one costs nothing and fully isolates the test;
patching the counts in the other specs instead would have been fragile,
since the next person to add an unrelated Finance Health fixture would
break them again the same way.
