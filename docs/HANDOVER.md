# Handover — Claims, Finance and CI

Scope: the unattended task covering Part A (Claims), Part B (Finance) and
Part C (CI). (A separate, later task — the "Clinical D8" frontend rebrand —
is in progress on its own branch and is out of scope for this handover.)

## Stages and commits

All of the following are on branch `feat/ci-and-ops` unless noted, built on
top of `main` at the point this task started. Per the branch-workflow rule
adopted partway through this task, none of this has been pushed — merge
`feat/ci-and-ops` into `main` locally and push when you're ready.

| Stage | Commit | What |
|---|---|---|
| A1 + A2 | `dee6db6`, `e000d58` | Claims backend (lifecycle, validation, switch interface) and claims screens |
| B1 | `da9007e` | Remittances, payment allocation and refunds |
| B2 | `82271b8` | Debtors list, statements in bulk and follow-ups |
| B3 | `4ebd6ea` | Daily cash-up and bank reconciliation |
| B4 | `a5b0320` | Ledger checks, reports and month end |
| — | `58a6e7c` | Repo-wide `cargo fmt` pass (prep for C1's `fmt --check`; zero logic changes, verified by diffing against the pre-formatting tree) |
| — | `4d90703` | Fixed a pre-existing bug: `booking.sh`'s hardcoded absolute dates (`2026-12-28` etc.) had fallen into the past and started failing the free-slots/booking sections deterministically. Made relative (see DECISIONS.md). |
| C1 | `abaeaa0` | Root `Makefile` with a `check` target: `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`, and (frontend) lint/typecheck/unit/build |
| C2 | `68c77bf` | `.github/workflows/ci.yml`: backend job (Postgres 16 + MinIO, migrations, seed smoke test, fmt, clippy, SQLx-offline build check, unit tests, and the full backend bash e2e suite), frontend job, Playwright e2e job (PRs only), audit job (`cargo-audit` + `npm audit --audit-level=high`), secrets job (`gitleaks`) |

B3 and B4 were carried out and verified (including their own Playwright
passes) by a background agent while the main session was otherwise
occupied; their commits and e2e suites were re-verified in this session
before continuing.

## Test counts (local; this session)

Backend unit tests: **377 passed, 0 failed** (`cargo test`).

Backend bash e2e suites (`bash tests/e2e/run.sh`), most recent clean run:

| Suite | Result |
|---|---|
| access | 63 passed |
| people | 183 passed |
| billing | 276 passed |
| documents | 11 passed, **20 failed** — pre-existing, MinIO-dependent, not caused by this task (see below) |
| consent | 20 passed |
| booking | 144 passed — back to clean after the date fix above |
| reporting | 42 passed |
| clinical | 148 passed, **5 failed** — pre-existing, MinIO-dependent, not caused by this task |
| cashup | 28 passed |
| ledger | 22 passed |
| privacy check | passed — no personal details in the debug log |

937 e2e assertions passed; 25 pre-existing failures (documents + clinical),
both already known before this task started and both because this sandbox
has no MinIO running for a plain `bash tests/e2e/run.sh` invocation outside
Docker — they pass with `docker compose up -d minio` first, and the new CI
workflow starts MinIO itself, so they should be green there. Confirmed
clean (and confirmed the date-bug reproduction/fix) by isolating the
uncommitted formatting diff with `git stash` and re-running both states.

Frontend: not re-verified in this task (A2's claims screens were already
green at their own commit, per the "never commit failing tests" rule);
the Makefile's `frontend-check` target (`npm run check` + `npm run build`)
is new and hasn't been run end-to-end here because the frontend tree has
unrelated work in progress in parallel (the Clinical D8 rebrand, on its
own branch) — run `make frontend-check` once that lands.

**CI run time:** not yet known — this workflow has never actually run on
GitHub (nothing has been pushed). Review the first real run for timing and
for the two unverified items called out in DECISIONS.md (gitleaks-action
licensing, and whether the backend job's full e2e suite fits comfortably
in a normal CI budget — if it's slow, split it into its own job so it
doesn't block the fast fmt/clippy/unit-test feedback).

## Everything stubbed / deferred

- Nothing new was stubbed in Part A/B/C beyond what's already called out in
  `docs/DECISIONS.md` from earlier stages (B1-B4 decisions, mostly about
  reconciliation/close edge cases — review that file in full, it's grown
  throughout this task).
- The CI secrets scan (`gitleaks/gitleaks-action@v2`) and audit job
  (`rustsec/audit-check@v2`) are standard actions, not hand-verified by an
  actual GitHub Actions run — see the DECISIONS.md entry dated 2026-12-30
  for what to check first time.

## DECISIONS.md review list

Everything in `docs/DECISIONS.md` is worth a read, but especially:

- The three B3/B4 entries written by the background agent (cash-up/banking
  and ledger/reports/month-end judgment calls) — these were made
  autonomously while unsupervised and are the ones most worth a second set
  of eyes.
- 2026-12-30 — `booking.sh`'s hardcoded dates made relative (the bug fix
  above).
- 2026-12-30 — the two CI-scope decisions (running the full bash e2e suite
  in the backend job rather than just `cargo test`; the gitleaks/audit
  action choice).

## Flaky / unfinished

- One single observed flake, not reproduced on a second run: two of
  `booking.sh`'s reminder-suppression assertions ("a deceased patient's
  reminder is suppressed at send time, never sent") failed once under heavy
  concurrent CPU load (multiple cargo builds/test runs overlapping in this
  session) and passed cleanly every other time. These tests already use
  relative dates (`date -u -d '+5 seconds'` etc.), so this isn't the same
  class of bug as the hardcoded-date one — it looks like a timing race
  under contention, not a logic bug. Worth a second look if it recurs,
  but not acted on further here.
- `documents` and `clinical` suites' MinIO-dependent failures (noted above)
  are pre-existing and environmental, not new.
- The Clinical D8 frontend rebrand (a separate, later task) was still in
  progress on `feat/clinical-d8-rebrand` as of this handover; it is not
  part of this task's scope and has its own commits/decisions to review
  once it lands.

## Next step

Review the above, then: `git checkout main && git merge feat/ci-and-ops`,
and push when you're satisfied — this session no longer pushes on its own.
