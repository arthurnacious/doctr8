> **DRAFT — not reviewed by a lawyer.** This is a starting point for the
> patient-facing privacy notice (POPIA calls this the "notification to data
> subject" under section 18), written to describe what doctr8 and a
> practice using it actually do technically. It is **not** ready to publish
> or hand to a patient as-is. Before use: have a South African admitted
> attorney with POPIA experience review it, confirm it matches the actual
> practice's data handling (every practice may differ slightly — medical
> aid integrations, SMS/WhatsApp reminder providers, etc.), and confirm who
> is the "responsible party" versus "operator" for the specific
> relationship (see `docs/legal/OPERATOR-AGREEMENT.md` and the note below).
> See `docs/INCIDENT.md` for the breach-notification procedure this notice
> should be consistent with.

# Privacy notice — [Practice name]

*Template for a practice to adapt. Replace bracketed text. The practice is
expected to put this on its own letterhead/website, not doctr8's.*

## Who is responsible for your information

[Practice name] ("the practice", "we", "us") is the **responsible party**
under the Protection of Personal Information Act, 2013 ("POPIA") for the
personal information we hold about you as our patient. We use doctr8, a
practice management and clinical records system, as our **operator** —
doctr8 processes your information on our instructions and behalf, under a
written agreement between us (see `docs/legal/OPERATOR-AGREEMENT.md`), and
does not use it for its own purposes.

Contact for privacy queries: [practice information officer name and
contact details — POPIA requires every responsible party to designate
one].

## What we collect and why

- **Identifying information**: name, date of birth, sex, ID or passport
  number, contact details, address. Used to correctly identify you,
  communicate with you, and meet medical aid and regulatory
  record-keeping requirements.
- **Health information**: your medical history, consultation notes,
  vitals, allergies, chronic conditions, diagnoses, prescriptions, lab
  results and other documents, and letters (referrals, sick notes). This
  is "special personal information" under POPIA, processed because it is
  necessary for providing you with healthcare (POPIA section 32).
  - Your ID or passport number is stored encrypted, never in plain text,
    and is only ever decrypted by the application to display it to staff
    who are authorised to see it, or to check it against an existing
    record (see `docs/SECURITY-REVIEW.md`'s POPIA section for the
    technical detail, if your practice or you want it).
- **Billing and medical aid information**: account and membership details,
  invoices, claims and payment records, used to bill you and your medical
  aid correctly.
- **Appointment and communication information**: bookings, and reminder
  messages sent via SMS, WhatsApp or email, if you've asked for them.

## How long we keep it

We keep your health records for [practice's configured retention period —
see the practice's retention setting in doctr8; the system default is 72
months after your last visit, but your practice may have set a longer
period, consistent with HPCSA guidance of at least 6 years for an adult
patient, longer for a minor]. After that period, your record is flagged
for a staff member to review — it is never deleted automatically. You can
ask us to correct your information, or to ask that we stop actively using
it (see below); where the law requires us to keep a health record for a
minimum period, we keep it and restrict further use of it rather than
deleting it early.

## Who else sees it

- Staff at this practice, according to their role (e.g. a receptionist
  can see your demographic and billing details but not your clinical
  notes unless they also hold a clinical role).
- Your medical aid, for claims and membership verification.
- doctr8, as our operator, who hosts and operates the system — bound by
  the same confidentiality and security obligations we are, under our
  agreement with them.
- We do not sell your information, and do not share it for marketing
  purposes without your separate consent.

## Your rights

Under POPIA, you have the right to:

- ask what information we hold about you, and get a copy of it (we can
  provide an export of everything held about you, as a ZIP file, through
  doctr8's data-subject-request feature — ask reception or your
  practitioner);
- ask us to correct inaccurate or outdated information;
- ask us to restrict our processing of your information, or to delete it,
  subject to our legal obligation to retain medical records for the
  period noted above;
- object to our processing of your information in certain circumstances;
- complain to the Information Regulator if you believe we've handled your
  information unlawfully (contact details at the Information Regulator's
  website).

## Security

Your information is encrypted at rest (both the database and any uploaded
documents), access to it is logged, and only staff with a legitimate role
can see it. If we ever become aware your information may have been
accessed without authorisation, we will tell you and the Information
Regulator as required by law.

## Changes to this notice

[Practice name] may update this notice from time to time; the current
version is always available at [practice's own URL].

---

*Drafting notes for whoever finalises this (delete before publishing):*
- *Confirm the actual reminder/communication providers in use and name
  them if required.*
- *Confirm whether the practice shares data with any other third party
  not listed here (e.g. a billing service, a lab) and add them.*
- *Confirm the practice's actual configured retention period before
  filling in the bracket above.*
