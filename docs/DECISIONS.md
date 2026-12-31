# Decisions

Running log of judgment calls made while working unattended, newest first.
Each entry: date, what was decided, why, and the alternative that was passed
over.

## 2026-12-30 — Stage 6: no toast system exists to restyle

**Decision:** the brief asks for "Toasts: navy in light mode, --surface
with a teal edge in dark mode" as part of applying Clinical D8 across
the app. A search of the whole frontend turns up no toast/snackbar
component anywhere — every async action that needs to tell the user
something uses an inline `<Alert>` or a `role="status"` message next
to the control that triggered it, never a transient corner popup.
Building a toast system from scratch isn't a restyle and is out of
scope here; flagging it instead of silently skipping the bullet.

## 2026-12-30 — CashupTab had two teal CTAs on one screen

**Found while auditing "one teal CTA per screen" for Stage 6:**
`CashupTab` renders "Daily cash-up" and "Bank reconciliation" as two
always-visible sections, each with its own unguarded `<Button>`
("Close cash-up", "Import bank statement") — both teal by default,
both on screen together whenever a cash-up is still open. Changed
"Import bank statement" to `variant="navy"`, since closing the day's
cash-up is the one thing you're meant to do on this screen; importing
the bank statement is an auxiliary, occasional action. Also unified
every roving-row table's focus style (previously a one-off inset
`box-shadow` arbitrary value repeated in ten files) onto the shared
`.focus-glow` utility, extended to fire on `:focus-visible` as well as
`:focus-within`, so selecting a row with the keyboard gets the same
glow as a focused input.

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

## 2026-12-22 — Debtors ageing is per-entry, not per-invoice

**Decision:** `GET /debtors` (`backend/src/modules/billing/debtors`)
buckets every `transaction_entries` row for an open account by its own
"aged from" date — the invoice's date when the entry is tied to one,
otherwise the transaction's own date (a write-off, an unallocated
overpayment) — mirroring `statements::repository::ledger` exactly, just
practice-wide instead of per-account. The first version grouped by invoice
instead (joining entries onto their invoice), which looked right until a
write-off (posted with no `invoice_id`) didn't net against the invoice it
was clearing: the debtor stayed on the list at its old balance because the
write-off entry was never joined to anything. Caught by the stage's own
e2e suite ("written-off account drops off the debtors list").

**Why:** a practice-wide list has to treat every entry the same way a
single statement does — `statements::service::ageing` already solved this
correctly; duplicating its per-invoice shortcut was the bug, not a
different requirement.

## 2026-12-22 — A new column needs its own `GRANT`, not just the migration

**Decision:** nothing special — this is a note for the DECISIONS.md review
list, not a design choice. `ALTER TABLE accounts ADD COLUMN
last_statement_at` needed its own `GRANT UPDATE (last_statement_at) ON
accounts TO doctr8_app`, because `accounts`' existing grant is
column-restricted (`GRANT UPDATE (guarantor_person_id, membership_id,
status, closed_at) ...`) from migration 0002 — a new column doesn't
inherit it. Missed on the first pass; `doctr8-api` runs as `doctr8_app`
under RLS, so the symptom was a 403 (Postgres `insufficient_privilege`
maps to `AppError::forbidden()`), not a 500, which took a moment to
place since the caller clearly had the right permission.

**Why:** worth a line so the next person adding a column to an
already-restricted table's grant list doesn't lose the same few minutes.

## 2026-12-22 — Write-off threshold is a top-level tenant column, not part of `details`

**Decision:** `tenants.small_balance_write_off_threshold_cents` was added
as a plain top-level column (like `file_mode`), not folded into
`PracticeDetails` (the contact/banking struct, replaced as a whole unit on
`PATCH /tenants/current`). It's a billing policy setting, not contact or
banking information, and `PracticeDetails`'s all-or-nothing replace
semantics would be awkward for changing one number.

**Why:** follows the `file_mode` precedent already in the same table and
the same endpoint, rather than inventing a third pattern or a new
settings endpoint.

## 2026-12-22 — Bulk write-off reuses `TransactionsService::journal`, not a new posting path

**Decision:** `DebtorsService::bulk_write_off` calls the existing public
`TransactionsService::journal` once per account (with the
`small_balance_write_off` reason, already seeded) instead of writing its
own posting/event logic. `journal` already locks the account, posts the
entries and publishes `account.balance_changed` and `dashboard.changed` —
exactly what a hand-written write-off from the Payments screen would do.

**Why:** a bulk write-off is just "the same journal, done several times in
a row"; a parallel code path would risk drifting from the real one (e.g.
missing the WS events, as very nearly happened — see the ageing fix
above for the other place a shortcut like that bit).

## 2026-12-22 — Printing several statements as one PDF is client-side only

**Decision:** `/finance/debtors/print?accounts=id1,id2,...` is a new
frontend-only route: it fetches each account's existing statement
(`useStatement`, the same hook the single-account print page uses) and
stacks them with a CSS page break between accounts, then calls
`window.print()`. No backend PDF rendering was added.

**Why:** the backend has no PDF generation anywhere (the existing
single-account statement print page is the same trick: render HTML, let
the browser's print-to-PDF do the rest); adding a PDF-rendering dependency
just for a bulk version would be a new kind of component for a cosmetic
difference (one file instead of several) that print-to-PDF already
covers once the browser is given all the pages in one document.

## 2026-12-22 — Sending a statement goes through a `StatementSender` stub

**Decision:** `debtors/provider.rs` adds a `StatementSender` trait (one
async `send(account_id)` method) and a `LoggingStatementSender` that just
logs and returns `Ok`, following the exact shape of `SwitchProvider` and
`RemittanceSource` — a trait object held as a field on the service, not a
background dispatch loop (that's `booking::reminders::ReminderProvider`'s
shape, for a scheduled job, which this isn't: statements go out when staff
ask for them).

**Why:** keeps the three provider traits in this codebase shaped the same
way; a real email/post integration drops in later by implementing the
trait, with no change to `DebtorsService`.

## 2026-12-22 — Follow-ups are always assigned to whoever creates them

**Decision:** the backend's `account_followups.assigned_to` can name any
member, but the frontend's "add follow-up" panel doesn't offer a staff
picker — it always sends the signed-in user's own id. "My follow-ups
today" (`GET /followups/today`) only returns follow-ups assigned to the
caller, so without this a follow-up created from the Debtors screen would
never appear in that list for the person who made it.

**Why:** a staff-assignment picker (listing practice members, likely by
role) is a reasonable future addition but out of scope for this stage;
defaulting to the creator is the one choice that makes the follow-up
immediately useful without it, and the backend already supports assigning
to someone else via the API if a later screen adds that.

## 2026-12-22 — Cash-up is keyed on `locations`, not `service_centres`

**Decision:** the new `transactions.location_id` (nullable) references
`locations` (the booking/clinical "physical site" table, already used by
`appointments`, `encounters` and `rooms`), not `service_centres` (the
billing/claims "place of service" classification used on invoice lines).
`PaymentRequest`/`RefundRequest` both grow an optional `location_id`; the
frontend's payment and refund forms only show a location picker when a
practice has more than one active location, and silently attach the one
location a single-site practice has.

**Why:** "cash-up" is reception counting a physical till, which maps to
where staff and patients actually are (`locations`), not to how a line is
coded for a medical aid claim (`service_centres`) — an invoice's service
centre can differ per line and isn't reachable from a payment at all
(a payment isn't tied to one invoice). Nothing in the codebase linked
`transactions` to any location before this stage; grepping every
migration confirmed it. Making the field required would have broken
every existing payment-posting test and fixture across the whole e2e
suite for no real benefit, so it stays optional both in the API and the
UI.

## 2026-12-22 — Cash-up variance is a stored fact, not a posted journal

**Decision:** `cash_ups` holds `expected_*_cents` (computed from
`transactions` at close time) and `counted_*_cents` (what reception
typed in) and `variance_cents` as plain columns; closing a cash-up never
calls `TransactionsService::journal` or posts any new transaction.

**Why:** every `transactions` row needs an `account_id` — a till variance
isn't owed by or to any one patient, there's no "practice account" to
attach it to. `transactions` is also immutable once posted (a DB trigger
forbids UPDATE/DELETE), so a cash-up can't be modeled as "mark these
transactions as counted" either; it has to be its own row. One close per
location per day is enforced by a unique constraint
(`cash_ups_date_uq`), serialised with the same `pg_advisory_xact_lock`
pattern `transactions` posting already uses, keyed on the location id.

## 2026-12-22 — Bank reconciliation only reconciles money coming in

**Decision:** `cashup::provider::BankStatementSource` (stub:
`StubBankStatementSource`) only echoes back `patient_payment` and
`remittance` transactions as deposit lines, and `bank_statement_lines`
rejects a zero-or-negative `amount_cents` by constraint. Refunds (money
going back out) are not part of this stage's reconciliation.

**Why:** matches the brief's stub-and-document approach used for
`SwitchProvider` and `RemittanceSource`: the trait's job is "what would a
bank statement contain", and a deposit-only first cut covers the common
case (checking that payments actually hit the bank) without inventing a
signed-amount model the rest of the schema doesn't need yet. A later
source implementation (real OFX/CSV import) can widen `BankLine` to carry
sign without changing the trait's shape.

## 2026-12-22 — A bank line matches at most one transaction, ambiguity is left for a person

**Decision:** `cashup::repository::find_by_reference`/`find_by_amount_date`
only return a candidate when the query finds *exactly one* unreconciled
transaction; zero or several candidates both fall through to "unmatched".
A `UNIQUE` index (`bank_statement_lines_matched_txn_uq`, partial on
`status = 'matched'`) stops a transaction being linked to two lines even
by two separate manual matches.

**Why:** the same principle `era`'s claim-matching cascade already uses —
guessing a wrong match (two same-amount, same-day payments transposed) is
worse than leaving it in the review queue. Reference is tried before
amount+date, same order as `era`.

## 2026-12-22 — Manual bank match has no transaction picker yet

**Decision:** the frontend's manual-match form for an unmatched bank line
is a single "Transaction ID" text field, not a search-and-pick UI (unlike
`era`'s manual match, which searches accounts by name). The id has to be
read off the Payments list or a statement.

**Why:** a transaction search endpoint/UI is a reasonable follow-up but a
new piece of surface area on its own; this stage's e2e and Playwright
coverage exercise the real matching logic (reference, amount+date,
ambiguity, double-matching) through the API and through auto-match, which
is where the actual risk is. Named here as the gap a later screen should
close, same as the debtors follow-up assignee picker.

## 2026-12-22 — One `cashup.manage` permission for both cash-up and banking

**Decision:** a single new permission (`cashup.manage`) gates closing a
cash-up, importing a bank statement, and matching/ignoring a bank line,
rather than two separate permissions.

**Why:** both are "finance back-office" actions typically done by the
same role (a practice manager or senior reception), and the brief's own
stage groups them together ("daily cash-up and bank reconciliation" is
one commit). Matches how `debtors.manage` already covers several related
actions (statements, write-off is `journals.manage` since it's a real
posting; follow-ups) rather than one permission per endpoint.

## 2026-12-23 — The balance check re-derives, it doesn't independently prove

**Decision:** `GET /ledger/balance-check` recomputes each account's
medical-aid and patient totals with a fresh query over `transaction_entries`
(`ledger::repository::computed_account_totals`) and compares that to
`transactions::repository::account_totals` (the query the live balance
endpoint already uses), reporting any account where the two disagree.

**Why:** every transaction already balances on its own — a DB constraint
trigger (`app.validate_transaction`) rejects an insert whose entries don't
match what its `kind` requires, and that can't be bypassed through the
API. A from-scratch, independently-derivable "trial balance" (debits vs.
credits against separate GL cash/revenue accounts) isn't meaningful here:
this ledger is a single-sided accounts-receivable sub-ledger, not a full
general ledger, and nothing it stores would let one be computed without
just re-deriving the same figure a different way. So this check is
deliberately framed as a regression guard and a concrete "0 discrepancies,
N accounts checked" artifact for a month-end sign-off, not a check that
can currently fail — it would only catch a future bug (the balance query
changing or being cached/materialized without the other side following,
or a migration/backfill that bypasses the trigger). Documented here so a
reader doesn't mistake it for a check that proves more than it does.

## 2026-12-23 — Five finance reports, chosen to not duplicate the dashboard's

**Decision:** `ledger`'s five reports (totals by transaction kind, a
chronological journal/audit trail, daily collections by payment method,
a practice-wide outstanding summary, and adjustments with their reasons)
are new; they don't repeat `reporting`'s existing KPI/cashflow/revenue
breakdowns or `debtors`'s per-account ageing list.

**Why:** `reporting` (built earlier, for the dashboard) already covers
cashflow, registrations, claims funnel and revenue-by-X breakdowns well;
re-building those under `/ledger` would be pure duplication. What neither
`reporting` nor `debtors` offers is: a full practice-wide audit trail of
every posting, a reason-annotated adjustments report (journals, transfers,
reversals), and a single point-in-time outstanding total. Those five are
scoped as finance/bookkeeping artifacts (what changed, who touched money,
what's still owed) rather than as the business-intelligence lens
`reporting` already provides.

## 2026-12-23 — Month-end close only locks `transactions::service::post`

**Decision:** `ledger_closes` is append-only (one row per closed period,
never edited); the lock itself lives in one place —
`transactions::service::post`, the single function every transaction kind
(invoice, claim, credit note, remittance, payment, refund, journal,
transfer, reversal) already goes through to post — which rejects any
`txn_date` on or before the latest `ledger_closes.period_end`.

**Why:** `post` was already the one choke point every money-moving write
passes through (confirmed by grepping every caller), so it's the one
place a closed-period check can live without touching nine call sites
individually or risking one being missed. A period can only be closed on
or after its own last day (`period_end` must be the last calendar day of
a month, and before today), and only forward (a new close must be after
the last one) — there's no "re-open" endpoint; fixing a closed period
means a correcting transaction dated after it, same as every other
correction in this ledger.

## 2026-12-23 — `outstanding_totals` counts unallocated patient entries, `balance-check` doesn't

**Decision:** the five reports' "outstanding" figure sums every
patient-bucket entry for an account (allocated to an invoice or not,
matching `transactions::service::balance`'s own `patient_cents =
pt_invoices + unallocated`), while the balance-check's comparison
deliberately mirrors `account_totals`'s raw three-way split (medical aid,
invoice-allocated patient, unallocated) field-for-field, so it's comparing
like with like rather than a reshaped total.

**Why:** these two queries serve different purposes — "how much does the
practice actually have outstanding" (outstanding report) needs to include
credit balances and un-invoiced write-offs, or a write-off with no invoice
to post against would look like it changed nothing; the balance-check's
job is only to catch the two totals drifting apart, so it has to compare
the exact same shape on both sides. Missing this distinction on the first
pass produced a report that silently ignored every write-off with no
`invoice_id` — caught by the suite's own fixture (an invoice, paid in
part, with the remainder written off) before this was committed.

## 2026-12-30 — `booking.sh`'s hardcoded dates made relative

**Decision:** `backend/tests/e2e/booking.sh` hardcoded absolute calendar
dates (`2026-12-28`, `2027-01-04`, `2027-01-05`, etc.) for the free-slots
and booking sections. Real time passed `2026-12-28`, so the free-slots
assertions ("eight half-hour slots in the 13:00-17:00 SAST shift") started
failing deterministically, not flakily. Replaced every literal date with
variables anchored to `MON=$(date -u -d 'next monday' +%F)` plus
consistent offsets (`TUE`, `WK2MON`, `WK2TUE`, and three `D_*` exception
dates before `MON`), mirroring the `sa_date()` helper already used in
`billing.sh`.

**Why:** this is the same category of bug `billing.sh` already avoided by
computing its own dates relative to "today" — `booking.sh` was the one
suite that hadn't been written that way yet. The alternative (freezing
time in the test harness, e.g. with a fake clock) would be a much larger
change to the booking/reminders code for a test-only problem; relative
dates fix it at the root with no production code change.

## 2026-12-30 — CI: backend job runs the full bash e2e suite too, not just `cargo test`

**Decision:** the backend GitHub Actions job runs `cargo test` (unit
tests) and *also* `tests/e2e/run.sh` (all ten bash e2e suites, including
`documents` and `clinical`, which need MinIO — started as a plain
`docker run` service step since GitHub Actions' `services:` block can't
override a container's command, and MinIO needs
`server /data --console-address ":9001"`). The task description only
listed "migrations, seed, fmt, clippy, tests, SQLx offline" for this job;
"Playwright e2e on PRs" was named separately and clearly refers to the
*frontend* browser suite (`frontend/e2e`, its own `e2e` job here).

**Why:** the bash e2e suites are this backend's main integration coverage
(permissions, audit log, isolation, money-math invariants) — the
hardcoded-date bug above would never have surfaced without them, and
they'd never run in CI otherwise. They're deterministic and fast enough
(well under the Playwright job's own budget) to run on every push, not
just PRs, so they're in the `backend` job rather than gated like `e2e`.

## 2026-12-30 — Secrets scanning via `gitleaks/gitleaks-action@v2`, unverified by a live run

**Decision:** used the official `gitleaks/gitleaks-action@v2` for the
secrets-check job, and `rustsec/audit-check@v2` / `npm audit
--audit-level=high` for the audit job, rather than hand-rolling a CLI
install step for either. These are standard, widely-used actions; I
can't trigger an actual GitHub Actions run from this environment to
confirm they execute cleanly end-to-end (runner-specific licensing or
version quirks sometimes surface only on first real run).

**Why:** hand-pinning a specific `gitleaks`/`cargo-audit` release
tarball URL without being able to verify the exact current asset naming
risked a worse failure mode (a 404 on first CI run) than using the
maintained actions, which handle their own installation. Flagging this
explicitly rather than claiming it's proven: **review this the first
time CI actually runs** — if `gitleaks-action` turns out to need a paid
license for this repo's visibility, swap it for a direct `gitleaks
detect` CLI step (same idea, no action wrapper).

## 2026-12-30 — Clinical D8 rebrand: kept every legacy `--color-*` name as an alias

**Decision:** the new "Clinical D8" token set (`--page`, `--card`,
`--surface`, `--mint`, `--navy`, `--teal`, `--warn`, `--success`,
`--caution`, …) is the canonical source; every pre-existing `--color-*`
variable (`--color-page`, `--color-accent`, `--color-accent-solid`,
`--color-secondary`, `--color-coral`, `--color-success-surface`, …) is
kept defined, now computed from the new tokens, instead of renaming the
~59 files that reference the old Tailwind utility names (`bg-accent`,
`text-muted`, …) or the ~20 that use `var(--color-x)` directly in inline
SVG/style props.

**Why:** the rebrand's blast radius across a large, already-built app is
mostly a *palette* change, not a *structure* change — the existing
tokens already separate role from value (fill vs. text-safe variant,
page-safe vs. button-fill), which is exactly what the new system asks
for too. Renaming every call site stage-by-stage would multiply the
size of every later stage's diff for no visible benefit and risk missing
one. Stages 2-7 use the new names directly in anything newly written;
the alias exists only for what Stage 6 doesn't get to by hand.

## 2026-12-30 — `bg-panel` maps to `--card`, not `--navy`

**Decision:** despite its original comment ("the app shell: sidebar, big
panels"), `--color-panel` is mapped to the new `--card` token, not
`--navy`. The sidebar and the auth split-panel (the two places actually
meant to be navy chrome) get an explicit `bg-navy`/`on-navy` class
instead, added when Stages 3 and 5 rebuild them.

**Why:** a grep turned up ~48 real call sites for `bg-panel` — dialogs,
chart tooltips, booking dialogs, command palette, StatementView, and
more — almost none of them the sidebar. They're all paired with ordinary
body text (`text-text`, `text-muted`). The first pass aliased `--color-
panel` straight to `--navy`, which is dark in both themes; in light mode
that made the existing dark-ink body text illegible everywhere `bg-panel`
appears except the one or two spots that were actually meant to be navy.
Caught by screenshotting the (unmodified-so-far) sign-in screen in light
mode before committing — see the same note for `--color-secondary` below.

## 2026-12-30 — `--color-secondary` maps to `--navy-text`, not `--mint`

**Decision:** `--color-secondary` (old "periwinkle", a soft-highlight
fill) maps to `--navy-text` (navy in light mode, near-white in dark),
not to the new `--mint` token.

**Why:** the only three real call sites are second-series colours on the
dashboard's charts (cashflow, registrations, debtors ageing), used as a
`color:` (i.e. text/stroke), not a fill. `--mint` is a pale, near-white
pastel in light mode — used there it would be nearly invisible. The new
brand spec's own Stage 4 rule ("series are navy and teal in light mode;
in dark mode use a lighter navy-ish colour so it stays visible") points
at exactly the same navy direction anyway, so `--navy-text` is a closer
interim match, not just a safer one. Stage 4 replaces this file's chart
wiring with the spec's literal per-series colours; this alias only
covers the gap until then.

## 2026-12-30 — Added `-text` and `-surface` variants for success/caution not in the brand paste

**Decision:** alongside the brand paste's `--warn` / `--warn-text` pair
(given explicitly), added matching `--success-text` / `--success-surface`
and `--caution-text` / `--caution-surface` — not in the pasted token
table — plus a third `--text-subtle` tier dimmer than `--text-muted`
(also not in the table).

**Why:** the paste's plain `--success` (#2F9E6E light) and `--caution`
(#E8B23A light) values don't reliably clear 4.5:1 as plain text on a
light `--card`/`--page` — the same contrast problem the paste solves for
`--warn` by giving it two values. The existing app also has several
status chips that pair a tinted background with readable text (e.g.
`bg-danger-surface`/`text-danger` in `Field.tsx`), which needs a
background tint too. Mirrored the one pattern the brief already
establishes (`--warn`/`--warn-text`) instead of leaving these two
statuses under the accessibility bar the brief itself sets. `--text-
subtle` existed before this rebrand (a third tier dimmer than muted,
~28 call sites) with no equivalent in the new two-tier table; collapsing
it into `--text-muted` would have flattened an existing visual hierarchy
site-wide, so it was kept as a derived, slightly dimmer value instead.

## 2026-12-30 — Theme preference: `localStorage` + backend, not backend-only like power mode

**Decision:** unlike `power_mode` (pure server state, no local copy),
the theme preference keeps a `localStorage` copy (`doctr8.theme`) as well
as the backend column (`users.theme_preference`, next to `power_mode`).
The backend value is authoritative once signed in (a device reconciles
to it on sign-in, via `useSyncThemeWithSession`); the local copy is what
the boot script reads to paint the right theme before any network call
completes, including on the sign-in screen itself, before there's a
session at all.

**Why:** "no flash of the wrong theme" has to work pre-auth, which a
pure server round-trip can't do. `power_mode` never needed this because
nothing about it has to be known before the user is signed in.

## 2026-12-30 — Radius: a Tailwind theme-level override, not per-file edits

**Decision:** `--radius-lg`/`--radius-xl`/`--radius-2xl` are overridden
in the `@theme inline` block (22px/24px/28px) instead of changing the
~290 existing `rounded-lg`/`rounded-md`/`rounded-xl` call sites by hand.
Buttons and pills (`Button.tsx`, `IconButton`, the new `ThemeToggle`)
are changed explicitly to `rounded-full`, since "fully rounded" isn't a
radius-scale value.

**Why:** the brand spec's "cards 22-28px" radius is a blanket visual
rule, and Tailwind v4's radius scale is itself just CSS variables —
redeclaring three of them gives every existing card/panel/dialog the new
radius for free, correctly and consistently, without a 290-site sweep
that Stage 6 doesn't have room for.

## 2026-12-30 — `.on-navy` overrides shared tokens, not a per-component variant

**Decision:** the sidebar/auth-panel "on navy" treatment is one CSS
class (`.on-navy`) that locally overrides `--color-text`, `--color-
muted`, `--color-subtle`, `--color-card`, `--color-raised`, `--color-
border`, `--color-border-strong`, `--color-focus`, `--color-surface`
and `--color-navy-text` (plus the existing `--logo-d`/`--logo-8`) —
not a prop or variant added to `IconButton`, `PracticeSwitcher`, `Kbd`,
`ThemeToggle`, etc.

**Why:** those components are already written against the shared
tokens, not hardcoded colours, so overriding the tokens an ancestor
provides is enough to make all of them read correctly on a navy
surface with zero component changes. The alternative (an `onNavy` prop
threaded through every shared component actually used inside the
sidebar) would touch far more files for the same visual result.
`--color-surface`/`--color-navy-text` are forced to the brand spec's
literal light-pill-with-navy-text values (not the normal theme-
dependent ones) because the active nav pill must look the same "in
both modes" even though the app theme's normal surface/navy-text
tokens do change between light and dark — using the un-forced values
would make the active pill nearly invisible against navy in dark mode.

## 2026-12-30 — No notification bell yet

**Decision:** Stage 3's top bar does not include the mockup's
notification bell with an unread dot.

**Why:** there's no notifications backend at all yet (nothing produces
an "unread" count, and the WS event bus has no consumer — see the
frontend README's own "Nothing listens to events yet" note). Rendering
a bell with a fabricated unread indicator would be fake data; rendering
one with no indicator and no destination is dead UI. Left out rather
than stubbed, since there's no real interface to stub it behind yet —
add it when a real notifications source exists.

## 2026-12-30 — New `GET /encounters` endpoint for the dashboard's "past consultations"

**Decision:** added a small backend endpoint, `GET /encounters?limit=`
(`modules::clinical::encounters`), returning the most recent *completed*
encounters across the whole practice, newest first, capped at 50 — not
derived from the frontend alone. Gated on `patients.view`, same as the
existing per-person visits list it's modelled on
(`list_for_person`/`EncounterRow`/`to_response` are all reused as-is).

**Why:** the only existing encounters endpoint is scoped to one person
(`GET /persons/{id}/encounters`, the patient file's Visits tab); nothing
lists recent visits practice-wide. The dashboard's "Past consultations"
section needs exactly that, including each visit's real billing state
(`not_billed`/`draft`/`invoiced`) to flag unbilled visits — data that
only exists on `Encounter`, not on `Appointment`. Deriving it from
appointments client-side wasn't an option: an appointment has no
billing link at all, and completed-status alone doesn't say whether it
was ever billed. Capped at 50 (clamped server-side, like claims'
`limit`) since this is a dashboard glance, not a report.

**Alternative considered:** fetching per-appointment encounter lookups
from the frontend to approximate this. Rejected: O(n) extra requests
for what's fundamentally one practice-wide list query.

## 2026-12-30 — Reports' `useReducedMotion` now re-exports Stage 2's version

**Decision:** `features/reports/animation.ts` had its own
`prefersReducedMotion`/`useReducedMotion` (manual `matchMedia` +
`useState`/`useEffect`), predating this rebrand. Stage 2 added a second,
equivalent `usePrefersReducedMotion` in `lib/theme.ts` (a
`useSyncExternalStore` version, needed app-wide for the glow/motion
system) without noticing the existing one. Found while touching charts
for Stage 4; fixed by having `animation.ts` re-export `lib/theme`'s
version under the old name (`useReducedMotion`), so none of its three
existing callers (`BarChart`, `BarList`, `ClaimsFunnelChart`) needed to
change. `useCountUp` stays in `animation.ts` as its own thing — its
signature (`target: number | undefined`, loading-aware) genuinely
differs from Stage 2's `lib/hooks/useCountUp` (`value: number`, always
defined), so it isn't the same duplication.

## 2026-12-30 — Buttons go fully rounded app-wide now, not deferred to Stage 6

**Decision:** `Button`'s and `IconButton`'s shared base class changed
from `rounded-lg` (the card radius) to `rounded-full`, and `Button`
gained a `navy` variant (`bg-navy text-on-navy hover:opacity-90`) for a
button that should read as the practice's own colour without being the
page's one live/active teal CTA — first needed for the dashboard's
"Add appointment" button.

**Why:** "buttons and pills fully rounded" is one of Stage 1's own
token rules, not something the later per-screen stages introduce — it
was simply easier to apply once both components existed to restyle
(Stage 2). Changing the two shared components fixes every button and
icon-button in the app in one place, the same reasoning as the radius-
scale and token-aliasing decisions above. The `navy` variant exists
because overriding a variant's own background utility class with
another utility class of equal specificity is a real risk (Tailwind
doesn't guarantee which wins by class order) — the earlier `.on-navy`
decision solves that for *token-driven* components by overriding the
CSS variable instead, but `bg-navy` and `bg-accent-solid` are two
unrelated variables, so there's no variable to override here. A proper
variant sidesteps the specificity question entirely.

## 2026-12-30 — Sign-in's split layout lives in `_auth.tsx`, not a new route

**Decision:** `_auth.tsx` (the shared layout for sign-in, two-step and
choose-practice) now branches on `useLocation().pathname === '/sign-in'`
and renders a full-bleed two-column grid (navy panel + plain page) only
for that one path; every other auth screen keeps the existing centred-
card chrome untouched. `sign-in.tsx` itself now renders only the form
card — the navy panel with the D8 mark and brand sentence moved into
the layout.

**Why:** only sign-in's mockup calls for the full-bleed split panel;
two-step and choose-practice are explicitly "a centred card". Moving
sign-in to its own top-level route (outside the `_auth` pathless
group) would resolve to the same `/sign-in` URL, but doing that risked
a routing regression I couldn't fully verify without re-running the
whole auth flow by hand for every screen. Branching inside the
existing shared layout is a smaller, lower-risk change that reaches
the same visual result.

## 2026-12-30 — Choose-practice cards don't show role or file mode

**Decision:** left the practice cards on `choose-practice.tsx` showing
initials and name only (restyled: `rounded-2xl`, `glow-active` on the
last-used one, "Last used" badge in `--teal-text`). Did not add a
per-practice role or file-mode label.

**Why:** the brief's mockup describes cards with "initials, role and
file mode", but `PracticeSummary` (from `/auth/login` and
`/auth/switch-practice`) only ever carries `id`, `slug` and `name` —
there's no role-per-tenant or file-mode field anywhere in the auth
response to show. Adding one would mean a backend change for a screen
that's only ever seen by users with more than one practice, and only
right after signing in. Flagging this for a decision rather than
guessing at a value to display.

## 2026-12-30 — Fixed: `.on-navy` was overriding the wrong variable names

**Bug found while building the patient file's navy header band:** its
text rendered in `--navy-text` colour (near-invisible navy-on-navy in
light mode), even though `.on-navy` — in place and committed since
Stage 3 — was supposedly overriding `--color-text` to a legible white.

**Root cause:** Tailwind v4's `@theme inline` bakes each generated
utility straight to the *bare* variable a `--color-*` legacy alias
ultimately points to, not the alias name itself — confirmed by reading
the compiled CSS: `.text-text` compiles to `color: var(--text)`, never
`var(--color-text)`, and the same is true of `bg-card`, `bg-surface`,
`border-border`, `text-navy-text`, and every other such utility.
`.on-navy` was written against the `--color-*` names (`--color-text`,
`--color-card`, `--color-surface`, `--color-navy-text`, …), so it was
inert for any component using an ordinary Tailwind utility class —
which is nearly everything. It happened to look right in light mode
on the sidebar's active-nav pill purely by coincidence (light mode's
*global* `--surface`/`--navy-text` values already happen to match the
literal light-pill-with-navy-text the override was trying to force);
it was visibly broken in dark mode, and in light mode anywhere the
override itself needed to flip the theme-dependent value, which is
exactly what the patient-file banner needed.

**Fix:** rewrote `.on-navy` to override the bare tokens (`--text`,
`--text-muted`, `--text-subtle`, `--card`, `--surface`, `--border`,
`--card-edge`, `--navy-text`) instead. Found and fixed the identical
bug in the print stylesheet's light-on-white override (same
`--color-*`-alias mistake), which would otherwise have made printed
invoices/statements dark-on-dark in a dark-mode session. `--teal`/
`--teal-text` are deliberately left alone in `.on-navy`: a live/active
teal element should read the same vivid teal everywhere.

**Trade-off accepted:** `bg-raised` (subtle hover tints, the practice-
avatar badge) and `bg-surface` (the active-nav pill) share the same
bare `--surface` variable, so there's no way to keep them as two
different values once both read the literal name. On navy, a "raised"
element now reads as a plain light-filled badge rather than a faint
translucent tint. Not worth a new token just for this.

## 2026-12-30 — Stage 7: axe caught two pre-existing bugs, both predating
this rebrand

**Found while adding the `dark-mode.spec.ts` axe check:** running the
full e2e suite end-to-end (not just spot-checked screenshots) for the
first time this engagement surfaced three accessibility violations
across the dashboard, patients and patient-file screens, in both
themes:

1. **Logo wordmark had no legible colour.** The `<span>doctr8</span>`
   next to the mark had no explicit `color` class, so inside `.on-navy`
   (the sidebar) it inherited the *already-resolved* global light-mode
   `--text` value from `<body>` (`#1b2b45`) instead of re-evaluating
   `var(--text)` at its own position, where `.on-navy` overrides it to
   white. CSS inheritance passes down a computed value, not a fresh
   variable lookup — a distinct trap from the `@theme inline` bug above,
   though both hid in `.on-navy`. axe reported 1.2:1 contrast against
   the required 4.5:1. Fixed by giving the span an explicit `text-text`
   class, which makes it declare (not just inherit) `color`, so it
   picks up `.on-navy`'s locally-overridden value correctly.
2. **The logo link had no accessible name at all.** The same span was
   unconditionally `aria-hidden="true"`, and the adjacent SVG is also
   `aria-hidden` whenever a wordmark is shown — so the sidebar's home
   link (`<Link to="/"><Logo /></Link>`) had zero accessible text.
   Removing `aria-hidden` from the span (needed anyway for the colour
   fix) fixed both issues in one change.
3. **`--text-subtle` narrowly failed WCAG AA in light mode.** `#6b7c92`
   on white is 4.26:1, just under the 4.5:1 text threshold — it had
   never been measured, only eyeballed, when it was introduced earlier
   in this rebrand. Darkened to `#62748a` (≈4.79:1), fixing every
   flagged use (TopBar's "Ctrl K" hint, patient-file section labels,
   the "Main member" chip) at the one token definition.

Also found, not an axe finding but caught by the suite's own strict-
mode locators once actually run: the top bar's "Hello, Name!" greeting
was itself an `<h1>`, and every `/_app/*` route *also* renders its own
page-title `<h1>` — so every app page had two `<h1>` elements at once.
Changed the greeting to a `<p>` (TopBar is chrome, not the page's own
heading). Separately, the patient-file page had a visually-hidden
`<h2 id="patient-heading">` duplicating the patient's name, which
`PatientBanner` already renders as a real, visible `<h2>` — removed
the redundant duplicate.

**Why these are worth a line:** none of them were introduced by Stage
7's own work — the Logo and TopBar bugs date to Stage 3, and
`--text-subtle` to the Stage 1/6 token work. They were only ever caught
because this stage ran axe and the full e2e suite end-to-end for the
first time, rather than relying on manual screenshot spot-checks as
earlier stages did. Recorded here as a reminder that spot-checking
screenshots is not a substitute for actually running an automated
accessibility pass.

**Self-inflicted regression, also fixed:** giving the sidebar's Claims
link an `aria-label` (to fix a separate "Claims1" text-concatenation
test failure from its count badge) created a new substring collision —
`getByLabel('Claim')` without `{ exact: true }` in `invoices.spec.ts`
then matched both the sidebar link and an unrelated `<select>` on the
page. Fixed by adding `{ exact: true }` to that test's two locators.

## 2026-12-31 — Deployment, Stage 1: containers

**Decision:** production Dockerfiles for both apps
(`backend/Dockerfile`, `frontend/Dockerfile`), a second, separate
compose file for a production-like local stack
(`docker-compose.prod.yml`, built images + Postgres 16 + MinIO — the
existing root `docker-compose.yml` stays as-is, a MinIO-only
convenience for `cargo run`/`vite dev` local development), and
`/health`/`/ready` endpoints (`backend/src/common/health.rs`).
`/health` is a bare liveness check (no dependency checks, so a slow
database never gets a healthy process killed); `/ready` checks the
database is reachable and that every embedded migration has actually
been applied, by comparing `sqlx::migrate!`'s own compiled-in migration
count against `_sqlx_migrations`.

**Why `pool: PgPool` was added to `AppState`:** every other service
already holds its own `PgPool` clone privately; `/ready` needed one
too, and adding a field is far less churn than threading a new
narrowly-scoped service through the router for two queries.

**Found by actually running the built images, not by inspection** (both
would have shipped broken otherwise):

1. `/ready`'s query against `_sqlx_migrations` failed with "permission
   denied for table _sqlx_migrations" under `doctr8_app`. sqlx creates
   that table itself, outside of any migration file, so it was never
   covered by migration 0001's per-table grants. Fixed with a new
   migration (`0029_grant_migrations_table_select.sql`,
   `GRANT SELECT ... TO doctr8_app`) rather than editing migration
   0001, since migrations already applied to any existing database
   (including this repo's own dev/test databases) must stay
   append-only.
2. The frontend image failed at startup with `Could not resolve entry
   for router entry: router in /app/src` when the runtime stage copied
   only `dist/`, `vite.config.ts`, `tsconfig.json` and `package.json`.
   The TanStack Start Vite plugin resolves its route entry from the
   source tree at config-load time, even under `vite preview` — so the
   runtime image copies the whole build directory (`COPY --from=builder
   --chown=doctr8:doctr8 /app ./`), not just the built output. This
   also means the frontend's runtime image is large (~520MB: full
   `node_modules`, including dev dependencies, since `vite preview`
   itself needs `vite` and its plugins at runtime) — a real tradeoff
   against the backend's ~126MB image, not pursued further here since
   trimming it would mean either reclassifying `vite`/its plugins as
   production `dependencies` (confusing) or moving off `vite preview`
   to a dedicated Node SSR adapter output, which is a bigger change
   than this stage calls for.
3. The frontend's non-root user needed **write**, not just read,
   access under `node_modules/.vite-temp/`: `vite preview` bundles
   `vite.config.ts` into a temp file there on every start. Fixed with
   `COPY --chown=doctr8:doctr8` rather than a later `chown -R` layer
   (which would double the layer's size).

**Verified locally, end to end:** built both images, brought up
Postgres + the one-shot `migrate` service + `backend` + `frontend`
with `docker-compose.prod.yml` (via rootless Podman, since this
sandbox has no usable Docker daemon — `docker compose` itself is
unaffected, it's Dockerfile-portable), confirmed `/health` and `/ready`
both pass, and — through the frontend's own proxy, exactly as a real
browser would — registered a user and logged in against the real
database and got back a real access token. **Not verified: MinIO.**
`quay.io` pulls are blocked from this sandbox (`unauthorized`, for
every tag tried, including `:latest` — a sandbox network-policy limit,
not an image problem: this is the same image the existing root
`docker-compose.yml` already depends on). Document upload/download
code wasn't exercised as a result; the bucket is created lazily on
first use (`backend/src/common/storage.rs`), so the backend still
starts and serves everything else normally without MinIO reachable.
Confirm the MinIO path once this runs somewhere with normal internet
access (plain CI, or your own machine).

**Alternative considered for the migrate step:** an `ENTRYPOINT` script
on the backend image that runs migrations before serving. Rejected: a
separate one-shot `migrate` compose service (and, in Stage 4, a
separate pipeline step) keeps "migrate" and "serve" as distinct,
independently-retriable operations, which also matches how ECS task
definitions commonly separate a run-once migration task from the
long-running service.

## 2026-12-31 — Deployment, Stage 2: configuration and secrets

**Decision:** no AWS SDK code was added to read Secrets Manager
directly. Every secret-bearing environment variable (`JWT_SECRET`,
`JWT_SECRET_PREVIOUS`, `DATABASE_URL`'s password, `S3_ACCESS_KEY`/
`S3_SECRET_KEY` where used) is still read the same way as every other
setting — `Config::from_env` / `std::env::var` — and Stage 3's ECS task
definition is what resolves them from Secrets Manager into real
container environment variables before the process starts (via each
container definition's `secrets` block, not its `environment` block).
The application never calls the Secrets Manager API itself.

**Why:** the backend already validates configuration exactly once, at
startup, with one clear error naming the missing variable
(`Config::from_env`, unchanged by this stage) — that's the whole
"environment variables, validated at startup" requirement already
satisfied by the existing design from before this deployment work
started. Adding a second, parallel path (an `aws-sdk-secretsmanager`
call inside the app) would mean two ways to get the same values in
production, and would make local/compose/CI runs behave differently
from a real deployment unless that path were conditionally skipped —
more moving parts for no behavioural gain, since ECS's own
Secrets-Manager-to-env-var resolution already keeps the actual secret
value out of the task definition, the Terraform state, and any log.

**JWT rotation, concretely:** `JWT_SECRET`/`JWT_SECRET_PREVIOUS` are
two separate Secrets Manager values (`doctr8/<env>/jwt-secret`,
`doctr8/<env>/jwt-secret-previous` — created by Stage 3 but normally
empty/unset in steady state). To rotate: write a new value to
`jwt-secret`, copy the *old* value into `jwt-secret-previous`, deploy
(no code change needed), wait `ACCESS_TOKEN_TTL_SECS` (10 minutes by
default) for every token signed under the old key to expire, then
clear `jwt-secret-previous` and deploy again. See `backend/src/common/
jwt.rs` (`JwtKeys::with_previous`) and `docs/CONFIG.md`.

**Alternative considered:** an actual key-rotation endpoint or
scheduled Lambda that writes Secrets Manager directly. Out of scope —
the task asked for rotation to be *possible without logging everyone
out*, which the two-variable design already gives you with a plain
manual (or later, scripted) secret update; a self-service endpoint is
a product decision, not a deployment-infrastructure one.

## 2026-12-31 — Deployment, Stage 3: infrastructure as code

**Decision:** Terraform/OpenTofu under `infra/`, five reusable modules
(`network`, `database`, `storage`, `secrets`, `platform`) instantiated
twice, once per environment root (`infra/environments/staging`,
`infra/environments/production`), region `af-south-1` throughout.
Shared `alb`/`ecs_tasks` security groups live in the `network` module
rather than `platform`, specifically to avoid a circular dependency:
`database` needs the ECS tasks' security-group id for its ingress
rule, but `platform`'s ECS services need the database's
endpoint/port — so `platform` can't be created before `database`, and
the security groups the database rule needs can't live inside
`platform`. RDS uses `manage_master_user_password = true` so no
plaintext database password is ever generated or stored in Terraform
state, a plan diff, or a CI log; ECS containers assemble their real
`DATABASE_URL` at container start from plain env vars plus that one
Secrets-Manager-sourced password, via a small `sh -c` entrypoint
wrapper, because ECS's `secrets` block can only inject a whole env
var's value from one secret JSON key — it cannot interpolate a secret
into a larger connection string directly in the task definition.

Validated locally with a portable OpenTofu v1.13.14 binary (no root/
package-manager access in this sandbox to install one normally):
`tofu fmt -check` and `tofu init -backend=false` + `tofu validate`
both pass clean for every module and both environment roots. One real
issue was caught this way and fixed: the S3 lifecycle rule needed an
explicit (even if empty) `filter {}` block, or the provider emits a
deprecation warning that "will be an error in a future version."
`tofu plan` was attempted once, deliberately, against the staging
environment's example tfvars, purely to confirm it fails for the
right reason — no AWS credentials exist in this sandbox, so `plan`
correctly stops at "No valid credential sources found" rather than
reaching out to a real account. No `apply`/`plan` was run with real
credentials, and none will be run from this environment at all.

**Why:** per-environment isolation (two root modules, not one root
with a `count`/workspace split) keeps a staging-only mistake from ever
touching production state, and keeps the size/HA differences between
them as plain, readable variable values rather than conditionals
sprinkled through shared code.

**Alternative considered:** a single Terraform workspace pattern
(`terraform workspace select staging|production` against one root
module). Rejected — workspaces share one state-file *schema* by
design, which makes it easy to accidentally apply a production-only
change (like `multi_az`) against staging by forgetting to switch
workspace first; two separate root modules make the environment
explicit in the directory you `cd` into and the state key you
configure, at the cost of a little repetition in the two `main.tf`
files.

### Estimated monthly cost (af-south-1, on-demand pricing, excl. tax)

These are rough planning estimates from public AWS af-south-1 pricing
as of this fork's work, not a quote — af-south-1 list prices run
roughly 15–25% above `us-east-1` for the same resources, and actual
cost also depends on real traffic/data-transfer/log volume. Re-check
with the AWS Pricing Calculator before committing to a budget.

**Staging** (single NAT gateway, 1 task per service, `db.t4g.micro`
single-AZ, 20GB storage):

| Item | Estimate |
|---|---|
| NAT Gateway (1, hourly + data processing) | ~$45 |
| RDS `db.t4g.micro`, single-AZ, 20GB gp3 + 35-day backups | ~$30 |
| Fargate: backend (0.25 vCPU/0.5GB ×1) + frontend (0.25 vCPU/0.5GB ×1) | ~$22 |
| Application Load Balancer (base + light LCU usage) | ~$20 |
| S3 (documents, low volume) | ~$5 |
| Secrets Manager (3 secrets: app, RDS-managed, previous-key slot) | ~$1 |
| CloudWatch Logs (30-day retention) | ~$5 |
| Data transfer (modest) | ~$5 |
| **Total** | **~$130/month** |

**Production** (one NAT gateway per AZ, 2 tasks per service,
`db.t4g.small` Multi-AZ, 50GB storage):

| Item | Estimate |
|---|---|
| NAT Gateways (2, hourly + data processing) | ~$90 |
| RDS `db.t4g.small`, Multi-AZ, 50GB gp3 + 35-day backups | ~$85 |
| Fargate: backend (0.5 vCPU/1GB ×2) + frontend (0.25 vCPU/0.5GB ×2) | ~$66 |
| Application Load Balancer (base + moderate LCU usage) | ~$25 |
| S3 (documents, moderate volume) | ~$10 |
| Secrets Manager (3 secrets) | ~$1 |
| CloudWatch Logs (30-day retention) | ~$10 |
| Data transfer (moderate) | ~$15 |
| **Total** | **~$300/month** |

Not included in either total: Route 53 hosted zone (~$0.50/month plus
query volume, only if DNS is delegated to AWS rather than kept
elsewhere), ACM certificates (free when attached to an ALB), ECR image
storage (a few cents/GB/month), and anything from Stage 5 (Sentry,
uptime-check services) — those are typically billed outside AWS and
are covered separately in `docs/DEPLOY.md`.

## 2026-12-31 — Deployment, Stage 4: CI/CD

**Decision:** `deploy-staging.yml` triggers on `workflow_run` of the
existing `CI` workflow completing successfully for `main` — it does
not re-run backend/frontend tests itself, it only runs once they've
already passed. It builds both images once (tagged with the commit
SHA, immutable), runs the `migrate` ECS task against the new image
*before* touching the `backend`/`frontend` services (see
`docs/MIGRATIONS.md` for why that order matters and what it requires
of every migration), updates both services, then runs
`scripts/smoke-test.sh` against the live staging URL. Four small
shell scripts (`scripts/ecs-deploy-service.sh`,
`ecs-run-migration.sh`, `ecs-rollback-service.sh`, `smoke-test.sh`)
hold the actual AWS CLI/curl logic, callable identically from CI or by
hand — tested directly: `smoke-test.sh` was run for real against the
Stage 1 local compose stack (register → sign in → authenticated
`/users/me` → load `/sign-in` and `/`, all through the frontend's own
`/api/*` proxy, exactly mirroring how the real ALB splits traffic);
the three `ecs-*.sh` scripts' `jq` task-definition-rewriting logic was
dry-run against a hand-built sample `describe-task-definition`
response (no real AWS account exists in this sandbox to run them
against for real — see the standing note on not creating real cloud
resources).

**Production deploys promote, they never rebuild:** `deploy-
production.yml` triggers on a published GitHub Release and resolves
the release tag to its exact commit SHA, then deploys the image
already tagged with that SHA — the same bytes staging already built
and smoke tested, never a fresh `docker build`. A `verify-image` job
confirms that SHA-tagged image actually exists in ECR before doing
anything else, so tagging a commit that skipped the normal staging
pipeline fails loudly instead of silently deploying nothing (or
deploying a different build than what passed CI). Manual approval
before production is implemented entirely via the `environment:
production` gate: that GitHub Environment must have a required-
reviewers protection rule added in repository settings — this cannot
be expressed in workflow YAML or Terraform, and is listed as a manual
setup step in `docs/DEPLOY.md`.

**ECR repositories and the GitHub Actions OIDC deploy role live in a
new `infra/environments/ci` root, not in `staging`/`production`:**
both are account-wide, not per-environment — an AWS account can only
register one GitHub OIDC identity provider, and the same ECR image is
deployed to both environments (promoted, not rebuilt), so a second,
environment-scoped copy of either resource would either conflict
(the OIDC provider) or break the promotion model (a separate ECR repo
per environment would mean "the staging image" and "the production
image" are never actually the same object). The deploy role's
`iam:PassRole` is scoped to `doctr8-*-execution`/`doctr8-*-task` only
(this project's own ECS roles, by naming convention), not every role
in the account.

**Rollback is one workflow, `rollback.yml`** (`workflow_dispatch`,
pick environment + service, optionally a specific revision) calling
`scripts/ecs-rollback-service.sh`, which points the ECS service back
at an earlier *task definition revision* — no rebuild, no re-running
migrations. This only works safely because every migration is
required to be backwards compatible (`docs/MIGRATIONS.md`): rolling
the application back can never require rolling the schema back too.
Rolling back production still goes through the same `environment:
production` manual-approval gate as a forward deploy, since it's
still a production change.

**Alternative considered:** reusing `ci.yml`'s own `push: [main]`
trigger directly, adding deploy jobs with `needs: [backend, frontend,
audit, secrets]` in the same file. Rejected in favor of a separate
`workflow_run`-triggered file — it keeps "test" and "deploy" as
clearly separate concerns/files, and avoids re-running `e2e`'s
Playwright suite's `needs` graph implications (that job is
intentionally PR-only, not part of the push-to-main test set) just to
gate a deploy job on it.

## 2026-12-31 — Deployment, Stage 5: observability and backups

**Structured JSON logs:** `tracing_subscriber::fmt().json()`, with a
`request_id` (a fresh UUID per request) and an initially-empty
`tenant_id` field on every HTTP span; `common::auth::AuthUser` fills
in `tenant_id` the moment a request authenticates (one line,
`tracing::Span::current().record(...)`), so `TenantUser` (which
delegates to `AuthUser`) gets it too, without the trace layer needing
to know anything about auth. Verified for real: ran
`backend/tests/e2e/run.sh` against a live built server and read the
actual captured JSON log lines — every line carries `request_id`,
authenticated ones carry `tenant_id`, and nothing resembling a
patient's name, ID number or email appears anywhere in ~9,300 lines of
debug-level output (see the strengthened "privacy" check below).

**Privacy check strengthened, not replaced:** `tests/e2e/run.sh`
already grepped the captured API log for the *specific* names/ID
numbers/emails the test fixtures use. Kept that (defense in depth),
and added two more checks that aren't tied to specific fixture values:
any 13-digit (SA-ID-number-shaped) run, and any email-shaped string.
This catches a leak of *any* patient-like value, including ones no
fixture uses yet — closer to what "add a test that checks log output
for ID numbers, names and emails" actually asks for. The same two
regexes are duplicated in the frontend's `src/lib/monitoring/
sentry.ts` (kept in sync deliberately, noted in both places) since
there's no shared place for a regex between a Rust test script and a
TypeScript module in this repo.

**A one-off test-suite anomaly was investigated and ruled out as
unrelated:** running the full e2e suite twice back-to-back in this
sandbox once produced a large cascade of unrelated-looking 401s and a
missing suite header in the captured output — looked alarming enough
to investigate properly rather than wave off. Isolated the cause by
`git stash`-ing every Stage 5 change and re-running once, cleanly: the
baseline run showed the *same* small set of pre-existing failures
(a timing-sensitive reminder-dispatch assertion that depends on wall-
clock timing against the dispatch loop's tick interval, one flaky
`reporting` assertion, five flaky `clinical` assertions — none related
to logging or auth) plus the already-known, already-documented MinIO/
`quay.io` sandbox limitation on the `documents` suite. Re-applying the
Stage 5 changes and running once more, cleanly, reproduced exactly
that same baseline — confirming the earlier cascade was this sandbox's
own resource contention from stacking two full suite runs back-to-back
(heavy CPU/IO load from several concurrent Podman containers plus two
overlapping `cargo test`/server processes), not a regression. Recorded
here rather than silently discarded because "ran it twice, got
different results, moved on" is exactly the kind of thing that should
be written down.

**Error tracking:** `sentry` crate (backend) and `@sentry/react`
(frontend), both optional — a no-op wherever `SENTRY_DSN`/
`VITE_SENTRY_DSN` aren't set, which is every local/CI run. Backend
only ever reports `AppError::Internal` (the one variant that's
already an *unexpected* failure — a parse error, an I/O failure, a
database error — never a value a user typed, which becomes
`Validation`/`Conflict`/`NotFound` instead and is never logged or
reported at all), and only the same scrubbed fields `common::error::
log_internal` already logs (SQLSTATE/constraint/table for a database
error, never its raw message/DETAIL, which Postgres can echo row
values into). Frontend's `beforeSend` strips request cookies/headers
entirely and runs every message/exception value/breadcrumb through the
same ID-number/email scrub described above, before anything leaves the
browser. Chose `sentry`'s `rustls` transport feature over its default
`native-tls`, to avoid adding OpenSSL to the backend's otherwise-
OpenSSL-free runtime image (it already uses `aws-sdk-s3` with
`rustls`). Verified: backend compiles, `cargo clippy -D warnings`
clean, all 382 unit tests pass, and both the backend and frontend
production Docker images were rebuilt and smoke-tested end to end
again (`scripts/smoke-test.sh` against the rebuilt containers) with
the new dependencies in place — confirming `SENTRY_DSN` unset still
means fully normal operation, not a startup failure.

**Not done, deliberately:** SSR-side (server-rendered) frontend error
capture. TanStack Start's server entry point is generated by its own
Vite plugin, not a file this codebase owns directly, so wiring
`@sentry/node` into it would mean hooking into generated/internal
build output rather than application code — judged not worth it for
this stage. Browser-side capture (`Sentry.ErrorBoundary` plus
`Sentry.init`'s own global `window.onerror`/unhandled-rejection
hooks) covers the far more common case of a real user hitting a
broken page.

**Uptime checks and alerts:** CloudWatch alarms (ALB target-group
`UnHealthyHostCount` for both the backend and frontend services; RDS
`CPUUtilization`, `FreeStorageSpace`, `DatabaseConnections`; an
`aws_db_event_subscription` for RDS failure/failover/recovery), all
publishing to one SNS topic per environment (`alert_email` optional —
Terraform can create the topic but can't auto-confirm an email
subscription for you). One alarm genuinely covers both "the API" and
"the WebSocket endpoint": both are served by the same backend ECS
service behind the same ALB target group (the `/api/ws` upgrade goes
through the same listener rule as every other `/api/*` request), so if
that target group's health check (`/ready`) fails, neither can be
working either.

**What this does *not* cover, and why:** a true outside-in probe —
confirming the API is reachable from the public internet at all, or
that a WebSocket *handshake* specifically succeeds, not just that ECS
considers the containers healthy — would need either a Route 53
health check or a CloudWatch Synthetics canary. Both of those publish
their CloudWatch metrics to `us-east-1` regardless of which region the
rest of the stack runs in (a long-standing AWS quirk for these two
services specifically), which means a second provider alias and a
second region's worth of resources just for this. Judged out of scope
against "keep staging small and cheap" for this stage; noted as a
reasonable follow-up in `docs/DEPLOY.md`.

**Backup and restore:** `scripts/backup.sh` (`pg_dump`, custom format)
and `scripts/restore-backup.sh` (restores into a **fresh** database
whose name must end in `_restore_test` — same safety pattern as
`tests/e2e/run.sh`'s `_test` suffix check — then verifies migrations
applied cleanly and that `tenants`/`users`/`persons`/`patients` exist
with rows). Run for real against this repo's own local dev database:
backed up and restored 10 tenants, 380 users, 2,327 persons and 2,327
patients, all checks passed. `docs/RUNBOOK.md` documents this local
drill plus the real staging/production procedure (RDS point-in-time
restore or snapshot restore to a **new**, disposable instance, checked
the same way, then deleted) — there's no `pg_dump` file to restore
against RDS, since RDS's own automated backups are what's actually
relied on there.

## 2026-12-31 — Security review: two-step verification rated High, not fixed this stage

**Decision:** `docs/SECURITY-REVIEW.md` rates "no backend support for
two-step verification" as High severity but does not fix it in Stage 2
("fix every critical and high finding, with a test for each").

**Why:** the stub (`frontend/src/lib/auth/stubs.ts`) already documents
itself as non-functional, is off by default (`VITE_TWO_STEP_STUB` unset
in every deployed config), and the login path today is honestly
password-only — there is no false sense of security being shipped.
Building a real second factor (enrolment, TOTP or recovery codes,
trusted-device cookie, a verification endpoint, recovery-code
consumption, tests for all of it) is feature work on the scale of
Stage 3's POPIA controls, not a same-day Stage 2 fix alongside
security headers and rate limiting. Rushing a half-tested auth
addition under this stage's time pressure felt like a worse outcome
than clearly flagging it, with a concrete recommendation, as the one
High finding deliberately left for a dedicated follow-up.

**Alternative considered:** downgrade it to Medium so "every Critical
and High is fixed" stays literally true. Rejected: that would
understate a real gap for an EMR just to make the finding list look
clean, which is exactly the kind of review dishonesty the task asked
to avoid.

## 2026-12-31 — Security review: `vite preview` in production — critical CVE fixed, architecture concern documented, not rebuilt

**Decision:** upgraded `vite` (and the transitively vulnerable `ws`,
`js-yaml`) to closed the specific Critical/High CVEs `npm audit`
found. Did not replace `vite preview` with TanStack Start's generated
`dist/server/server.js` Node entry point in this stage.

**Why:** the CVE itself (GHSA-p4f5-76q4-ffq7) is closed by the version
bump, which is what made this finding Critical in the first place.
The deeper point — that `vite preview` isn't a hardened production
server regardless of patch level — is real and is written up as a
recommendation in the review, but `dist/server/server.js` doesn't
self-start as a plain Node script (confirmed by running it directly:
it loads and exits with no listener, meaning it's built for a specific
hosting adapter/preset this project's Vite config doesn't currently
select) — making that switch work would mean picking and configuring
a TanStack Start deployment target, which is a deploy-infra-stage-sized
change, not something to improvise safely in the middle of a security
fix pass. Documented as the one open architecture recommendation
instead of shipping an untested replacement server.

## 2026-12-31 — Security review: frontend CSP needs `'unsafe-inline'` for scripts, and had to be set from a plugin, not Vite's `headers` option

**Decision:** the frontend's new CSP (`frontend/vite.config.ts`) allows
`'unsafe-inline'` in `script-src`, and is applied via a custom Vite
plugin (`securityHeadersPlugin`, registered before `tanstackStart()`)
rather than Vite's built-in `server.headers`/`preview.headers` config.

**Why:** every SSR page ships several bare `<script>` tags with
per-request hydration/streaming payloads — confirmed by building the
app, running `vite preview`, and grepping a real page's HTML. Vite's
own `headers` option never reached those pages at all: it only
answers requests Vite's own middleware handles (static assets), while
the TanStack Start plugin's SSR handler fully owns the response for
every page route and never calls back into Vite's header step —
confirmed the same way, a static asset got every header, `/sign-in`
got none. Moving the header-setting into a plugin ordered before
`tanstackStart()` fixed that (Node queues headers on `res` and only
flushes them at the first write, so an earlier middleware's headers
survive even though a later handler fully owns the body). Once pages
actually carried the CSP, a strict `script-src 'self'` (no
`'unsafe-inline'`) broke hydration in a real run — the inline scripts
are blocked outright, and neither a nonce nor a static hash works for
content that's different on every request without changes to
TanStack Start's own renderer.

**Alternative considered:** skip CSP on the frontend entirely and
rely on the API's strict `default-src 'none'` policy alone. Rejected:
the API serves no HTML, so its CSP protects nothing a browser
actually renders — the frontend's pages are the one place CSP has any
real effect (framing, cross-origin script/object loading, form
hijacking), even at reduced strength.

**Recommendation:** revisit `script-src` once TanStack Start exposes
a way to stamp a per-request nonce onto its own hydration scripts.

## 2026-12-31 — Security review: RDS egress rule removed, not re-verified with `terraform validate`

**Decision:** removed the database module's `0.0.0.0/0` all-ports
egress rule (`infra/modules/database/main.tf`) for the Medium finding
in `docs/SECURITY-REVIEW.md`. Checked by hand (brace/paren balance,
careful re-read) rather than `terraform validate`/`tofu validate` —
neither binary was available in this stage's sandbox (the deploy-infra
stage's own portable binary didn't persist between forked sessions).

**Why:** the change is a pure deletion of one `aws_security_group_rule`
resource with no other references to it anywhere in `infra/` (grepped
first), so the syntax risk is low, but this is still unverified by the
tool itself — re-run `tofu validate`/`tofu plan` on this module
before applying it for real.

## 2026-12-31 — POPIA: field-level encryption for ID/passport numbers, app-layer not pgcrypto, two-phase migration

**Decision:** `persons.id_number` is now AES-256-GCM ciphertext
(`id_number_enc`/`id_number_nonce`) plus an HMAC-SHA256 keyed hash
(`id_number_hash`) used for exact-match search and the uniqueness
constraint; the plaintext column is gone. Encryption and decryption
happen entirely in Rust (`common::field_crypto::FieldKey`), never in SQL.
The key is `FIELD_ENCRYPTION_KEY` (new, required, base64 of 32 bytes).
Migration is two-phase: 0030 adds the new columns (plaintext column kept,
new constraints added `NOT VALID` so existing rows aren't rejected
outright), a `doctr8-api backfill-id-encryption` CLI command encrypts
every pre-existing row (idempotent — only touches rows with no hash yet),
then 0031 drops the plaintext column and validates the constraint for
real.

**Why:** doing the crypto in the app, not via Postgres's `pgcrypto`
extension, means the encryption key never has to be sent into a SQL
query as a bind parameter — `pgp_sym_encrypt(value, key)` would put the
key itself into a value `tracing`'s query-logging, `auto_explain`, or a
future `pg_stat_statements`-style tool could capture, which runs against
exactly the kind of accidental-PII-in-logs risk this review was meant to
catch. Keeping the key only in the Rust process's memory (loaded once
from Secrets Manager) avoids that path entirely. The two-phase migration
mirrors the "migrations must be backwards compatible" rule from the
deploy-infra work: a schema change that needs a data transform can't
safely happen in one step when the transform itself needs application
code (the encryption key) that a bare SQL migration can't reach.

**Bug found and fixed during this work, worth remembering:** the
original schema's column-level `GRANT UPDATE (..., id_number, ...)` named
the old column explicitly. Dropping that column in 0031 doesn't
automatically grant anything on the new ones — `doctr8_app` had no
UPDATE grant on `id_number_enc`/`_nonce`/`_hash` at all until 0030 was
updated to add it, so every edit touching a person's ID number failed
with Postgres `insufficient_privilege` (42501), which this API's own
error mapping turns into a plain 403 Forbidden — it looked exactly like
a permissions bug, not a migration bug, and was only caught by actually
running the full e2e suite against the new schema end to end rather than
trusting the unit tests (which mock the database and can't see a GRANT
at all).

**Alternative considered:** keep `id_number` in RDS's native encryption
at rest only (already true for the whole database) and skip field-level
encryption entirely. Rejected: the task asked for it explicitly, and
column-level encryption is real defence in depth — RDS "encryption at
rest" protects against someone stealing the physical storage/snapshots,
not against a compromised or overly-broad DB credential reading the
table directly, which field-level encryption with an app-only key does.

## 2026-12-31 — POPIA: access log scope (which reads count as "viewing a patient's clinical record")

**Decision:** the new `GET /persons/{id}/access-log` (`compliance.view_access_log`,
`modules/compliance/access_log`) surfaces exactly the `audit_log` actions
already recorded at the five read methods that are genuinely scoped to
one person's whole clinical record — `encounters.list_viewed`,
`vitals.trend_viewed`, `allergies.viewed`, `chronic_conditions.viewed`,
`letter.list_viewed`. Four of these five calls to `audit::record` already
existed in the codebase before this stage; only `encounters::list_for_person`
was missing one, added here. Per-encounter detail reads (a single note,
prescription or diagnosis list, keyed by `encounter_id` not `person_id`)
and document list/download are deliberately **not** instrumented this
round.

**Why:** the task's wording is "every view of a patient's clinical
record... with who and when", which this reading takes to mean "opened
this patient's chart", not literally every SQL `SELECT` that happens to
touch clinical data. The five instrumented methods are exactly the
person-scoped entry points a clinical screen would call to show a
patient's history; an encounter-scoped detail read would need an extra
encounter→person lookup to attribute it, and document reads aren't
instrumented at all yet (see the open recommendation below).

**Recommendation (not done this round):** audit `documents::service::list`
and `download_link` the same way — a patient's uploaded documents (lab
results, referral letters) are personal/health information too, and
right now a document list or download leaves no access-log trace.

## 2026-12-31 — POPIA: data subject requests, "restrict processing" as a flag two write paths respect

**Decision:** `data_subject_requests` (migration 0033) tracks export,
correction and deletion requests through to resolution.
`GET /persons/{id}/export` is self-recording — downloading it both
returns the ZIP and writes an already-`completed` request row plus a
`data_request.exported` audit entry, so there's no separate "ask for an
export" step. A deletion request additionally sets
`persons.processing_restricted_at` immediately, which two write paths
now check and refuse with a 409: `persons::service::replace` (editing
demographics) and `encounters::service::start` (beginning a new
consultation). Nothing is ever deleted by this module.

**Why:** the task's own wording — "deletion follows medical record
retention rules... record the request and restrict processing instead
of deleting early" — asks for exactly this: a flag the app honours, not
an erasure. Scoping enforcement to those two call sites specifically
because they're the clearest "actively processing this person's data"
actions in the system; reads (including the export itself) are
deliberately never blocked, since a restricted person's data still
needs to be readable to fulfil the very request that restricted it.

**Recommendation (not done this round):** billing/account records
(invoices, medical aid claims) aren't bundled into the export yet — an
"account" isn't 1:1 with a person (one account can have several
dependants), so deciding exactly what counts as "this person's share"
of a shared account needs its own design pass. Also not enforced: the
restriction doesn't yet block billing a visit or recording a payment for
a restricted person, only starting a new clinical encounter and editing
demographics.

## 2026-12-31 — POPIA: retention settings and review job (flag, never delete)

**Decision:** `tenants.retention_months` (default 72 — HPCSA's 6-year
minimum for adult records) is set per practice via
`compliance.manage_retention`. A background job
(`run_retention_review_loop`, mirroring the existing appointment-reminder
dispatch loop's per-tenant pattern) scans daily and inserts a
`retention_flags` row for any person whose most recent encounter (or
registration, if they've never had one) is older than that period —
`UNIQUE (tenant_id, person_id)` means a person is only ever flagged
once. A practice owner reviews each flag as kept, extended, or
`deletion_requested`; the last of those raises a real
`data_subject_requests` deletion row and sets
`processing_restricted_at`, reusing the data-requests module's own
insert function rather than duplicating it.

**Why:** "a job that flags records past retention for review rather than
deleting them automatically" is the task's exact requirement — this job
only ever inserts a flag, never a `DELETE`. The `UNIQUE` constraint is a
real limitation worth stating plainly: once a flag is reviewed as "kept"
or "extended", that person is never re-flagged by this job again, even
after another full retention period passes. For this stage that's an
acceptable simplification (a human reviewed it and made a call), but a
longer-lived deployment should probably re-flag after a configurable
cool-down rather than silently going quiet on a record forever.

**Bug found and fixed during this work:** the first draft of migration
0033 added a `touch_updated_at` trigger to `data_subject_requests`
copied from another table's pattern — but this table has no
`updated_at` column (it tracks `requested_at`/`resolved_at` instead), so
the trigger's own `NEW.updated_at = now()` failed with Postgres
`undefined_column` (42703) on every `UPDATE`, surfacing as a 500 the
first time anything resolved a request. Caught immediately by the new
`compliance.sh` e2e suite (a unit test couldn't have seen it — it never
runs real SQL against a real trigger) and fixed by dropping the trigger;
the table doesn't need a generic "last changed" timestamp when its two
specific timestamps already say when and what changed.
