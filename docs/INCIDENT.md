# Incident response procedure

What to do when doctr8 may have had a personal information security
compromise ("breach" in POPIA's terms — Protection of Personal Information
Act, section 22) or any other security incident. This is an operational
procedure, not legal advice: the notification timing and wording below are
a reasonable starting point, but **have a South African lawyer review the
Information Regulator and patient notification steps before relying on
this document in a real incident.** See also `docs/legal/` (drafts, same
caveat) and `docs/RUNBOOK.md` for the restore drill this procedure may need.

## 1. Recognise and triage

Signs worth treating as a possible incident, not an inconvenience:

- Unexpected cross-tenant data in a response (seen by a user, or in a log).
- A leaked or compromised credential: `JWT_SECRET`, `FIELD_ENCRYPTION_KEY`,
  a database or AWS credential, a user's password.
- Unexplained database rows, exports, or admin actions in `audit_log`.
- A dependency CVE under active exploitation, or an unpatched one found
  during a routine audit (`cargo audit` / `npm audit` — see
  `docs/SECURITY-REVIEW.md`).
- A report from a user, a security researcher, or an automated alert
  (Sentry, CloudWatch, GuardDuty if enabled) that something looks wrong.

**On suspicion, immediately:**

1. Open an incident thread/channel and note the time, who's involved, and
   what's known so far. Keep this thread as the timeline of record —
   everything below gets logged here, with timestamps.
2. Assign an incident lead (whoever is on call, or the most senior
   engineer reachable) — one person makes the calls below, even if several
   people are helping investigate.
3. Classify severity (see table below). Re-classify as more is learned —
   it's normal to start at "unknown, assume high" and downgrade once the
   scope is clear.

| Severity | Examples | Response |
|---|---|---|
| **Critical** | Confirmed or likely access to patient health information (clinical notes, diagnoses, prescriptions, ID numbers) by an unauthorised party; a leaked credential with production access | Full procedure below, Information Regulator notification almost certainly required |
| **High** | A vulnerability that *could* have exposed personal information but no evidence it was exploited; a single account compromised with no evidence of data access beyond that account's own scope | Full investigation; notification decision depends on findings |
| **Medium** | A dependency CVE affecting a component that doesn't touch personal data directly; a misconfiguration caught before any external access | Fix and document; no notification expected |
| **Low** | A near-miss caught by an automated check (e.g. the e2e privacy log-scrubbing test failing in CI, never in production) | Fix and document |

## 2. Contain

Stop the bleeding before investigating the full scope — containment can
(and should) start while the timeline above is still being filled in.

- **Leaked credential:** rotate it immediately.
  - `JWT_SECRET`: set `JWT_SECRET_PREVIOUS` to the old value, deploy the
    new `JWT_SECRET` — see `docs/CONFIG.md`. Existing sessions keep
    working until they expire naturally; new tokens use the new secret.
  - `FIELD_ENCRYPTION_KEY`: **cannot be rotated in place** (see
    `docs/CONFIG.md`) — every encrypted value must be re-encrypted under
    the new key first. If this key is suspected compromised, that
    re-encryption project starts immediately in parallel with the rest of
    this procedure; it is not optional, since the old key still decrypts
    every ID/passport number in the database until it's rotated.
  - A database or AWS credential: rotate via Secrets Manager
    (`infra/modules/secrets`) and redeploy; revoke the old credential's
    access explicitly, don't just stop using it.
  - A user's password: force a reset (`UPDATE users SET password_hash =
    NULL WHERE id = ...` plus an invite/reset flow), and revoke every
    session (`UPDATE auth_sessions SET revoked_at = now() WHERE user_id =
    ...`).
- **Compromised or misbehaving account:** suspend the membership
  (`members.manage`) or disable the user (`status = 'disabled'`) and
  revoke every session as above.
- **Actively exploited vulnerability:** if there's a quick mitigation
  (disable a route, tighten a security group, roll back a deploy), do
  that first; the real fix can follow once the immediate exposure is
  closed.
- **Infrastructure exposure:** if a security group, S3 bucket policy, or
  IAM role is found open beyond what `docs/SECURITY-REVIEW.md`'s
  Infrastructure section describes as correct, close it immediately
  (Terraform change, applied as an emergency change if necessary — see
  `docs/DEPLOY.md`).

## 3. Investigate scope

Answer, as precisely as the evidence allows:

- **What** personal information was or could have been accessed —
  demographics only, or clinical/health information, or ID numbers
  specifically (POPIA treats health information and ID numbers as
  special/more sensitive categories — see `docs/legal/PRIVACY-NOTICE.md`).
- **Who** — which practices (tenants), roughly how many patients, named
  individuals if identifiable.
- **How long** the exposure window was open.
- **Whether it was actually accessed**, not just accessible. `audit_log`
  is the primary source for this (who viewed what, when —
  `backend/src/common/audit.rs`, and the patient-facing view of it at
  `GET /persons/{id}/access-log`, `docs/SECURITY-REVIEW.md`'s
  Authorization section). Application logs never carry personal data
  (`docs/SECURITY-REVIEW.md`'s Logging section) and so won't help
  identify *which* patients were affected — the database is the source of
  truth for that.
- **Root cause** — the specific bug, misconfiguration, or process failure,
  not just the symptom.

## 4. Notify

### The Information Regulator (POPIA section 22)

POPIA requires notifying the Information Regulator **as soon as reasonably
possible** after becoming aware a breach has occurred, where there are
reasonable grounds to believe personal information has been accessed or
acquired by an unauthorised person. "As soon as reasonably possible" is not
a fixed number of days in the Act — a working target of **within 72 hours
of confirming an incident meets the threshold** is a reasonable internal
deadline, but get this confirmed by counsel for the actual case at hand,
since the right call depends on the facts.

- Current contact details and submission process: the Information
  Regulator's website (search "Information Regulator South Africa breach
  notification" — deliberately not linked here, since contact details
  change and a stale link is worse than none; confirm the current URL at
  the time of the incident).
- A draft notification covering what the Regulator typically expects
  (description of the breach, categories and approximate number of data
  subjects affected, likely consequences, measures taken or proposed) can
  be assembled from the investigation notes in step 3 — have the incident
  lead draft it, and have a lawyer review before it's sent.

### Affected people (POPIA section 22(1))

Notification to data subjects is required once there are reasonable
grounds to believe personal information has been accessed or acquired by
an unauthorised person, sufficient to enable them to take protective
measures. In practice this likely means notifying affected patients
through the practice (practices are doctr8's direct customers and already
have the clinical relationship with their patients) rather than doctr8
contacting patients directly — confirm this against the operator
agreement (`docs/legal/OPERATOR-AGREEMENT.md`) for the specific
relationship, since who notifies whom is a contractual question as much
as a legal one.

A notification should cover, in plain language: what happened, what
information was involved, what's being done about it, and what the person
can do to protect themselves. Draft with a lawyer before sending — this is
not a step to improvise under pressure.

### Internal

Tell every affected practice (even if doctr8 does the patient notification
itself) before or at the same time as notifying patients — they should
never hear about an incident touching their own patients from the patients
themselves first.

## 5. Remediate and verify

- Deploy the actual fix (not just the containment step from §2).
- Add a regression test for the specific bug, the same way every finding
  in `docs/SECURITY-REVIEW.md` got one in Stage 2.
- Re-run the full e2e suite (`bash backend/tests/e2e/run.sh`) and the
  privacy log-scrubbing check it includes.
- If the incident involved infrastructure, re-verify with `tofu plan`
  before applying (see the Stage 2 caveat in `docs/DECISIONS.md` about
  this not always being possible in every environment — don't skip it in
  a real incident).

## 6. Post-incident review

Within a week of resolution, write up: timeline, root cause, what was
notified to whom and when, what's changed to prevent a recurrence, and
what (if anything) was missed by this procedure itself — update this
document if so. Keep the writeup; the Information Regulator or an
affected practice may reasonably ask for it later.
