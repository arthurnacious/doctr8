> **DRAFT — not reviewed by a lawyer.** This is a starting point for the
> written agreement POPIA section 21 requires between a responsible party
> (the practice) and its operator (doctr8), describing the technical and
> organisational measures actually in place. It is **not** a complete or
> binding contract: it is missing ordinary commercial terms (fees, term,
> termination, liability caps, indemnities, dispute resolution, governing
> law) that a lawyer needs to draft for doctr8's actual business
> relationship with practices. Have a South African attorney turn this
> into a real agreement before any practice signs anything based on it.

# Operator agreement — doctr8 and [Practice name]

This agreement is entered into between **[Practice legal name]**
("the practice", the responsible party for the purposes of the Protection
of Personal Information Act, 2013, "POPIA") and **[doctr8 legal entity
name]** ("doctr8", the operator).

## 1. Purpose

doctr8 provides a practice management and clinical records system that
processes personal information, including patients' health information,
on the practice's behalf. This agreement sets out the terms under which
doctr8 does so, as required by POPIA section 21.

## 2. doctr8's obligations as operator

doctr8:

1. processes personal information only to provide the service to the
   practice, and only on the practice's documented instructions — not
   for doctr8's own purposes, and not for any other practice's benefit;
2. treats all personal information it processes as confidential, and
   ensures its own staff and any sub-operators are bound by the same
   confidentiality obligation;
3. implements appropriate technical and organisational security measures
   to prevent loss, damage, or unauthorised access, including (as
   described in `docs/SECURITY-REVIEW.md`, which the practice may request
   a current copy of):
   - encryption of the database and stored documents at rest, and
     field-level encryption of ID/passport numbers specifically;
   - role-based access control, so practice staff only see what their
     role permits;
   - tenant isolation enforced at both the application layer and the
     database's row-level security, so one practice can never see
     another's data;
   - an access log recording who viewed a patient's clinical record and
     when, available to the practice's owner;
   - password hashing (Argon2id), rate-limited sign-in, and session
     expiry;
4. notifies the practice **immediately** on becoming aware of any actual
   or suspected security compromise involving the practice's patients'
   personal information, and cooperates with the practice's own breach
   response (see `docs/INCIDENT.md`);
5. assists the practice in responding to a data subject's request to
   access, correct, or restrict processing of their information (doctr8
   provides the practice tooling to do this directly — the export,
   correction-request, and deletion-request features described in
   `docs/SECURITY-REVIEW.md`'s POPIA section);
6. does not transfer personal information outside South Africa except
   [confirm actual hosting region/provider and fill in — as of this
   draft, doctr8's infrastructure is intended to run in AWS's Cape Town
   (`af-south-1`) region; if that changes, this clause and the practice's
   privacy notice both need updating];
7. deletes or returns all personal information on termination of this
   agreement, except where the practice's own legal retention
   obligations (see below) require it to be kept, in which case doctr8
   retains it under continuing confidentiality obligations until the
   practice confirms it may be deleted.

## 3. The practice's obligations as responsible party

The practice:

1. remains the responsible party for all personal information processed
   through doctr8, and is responsible for having a lawful basis to
   collect and process it (e.g. the patient relationship, consent where
   needed — see `docs/legal/CONSENT-FORM.md`);
2. configures its own retention period in doctr8 consistent with its
   professional and legal obligations (e.g. HPCSA guidance on medical
   record retention), and is responsible for reviewing records doctr8
   flags as past that period;
3. is responsible for deciding its own staff's roles and permissions
   within doctr8, and for removing access promptly when someone leaves
   or changes role;
4. provides its own patients with a privacy notice (see
   `docs/legal/PRIVACY-NOTICE.md`) consistent with this agreement;
5. is responsible for notifying affected patients and the Information
   Regulator of a breach as required by POPIA, with doctr8's cooperation
   under clause 2.4 above — the parties should agree in advance (not left
   to the moment of an actual incident) who makes this notification in
   practice, since doctr8 does not have a direct relationship with
   patients.

## 4. Security measures (detail, kept in sync with the system)

This clause exists so the agreement doesn't go stale as the system
changes: both parties agree the authoritative, current description of
doctr8's technical security measures is `docs/SECURITY-REVIEW.md` (and
its referenced `docs/DECISIONS.md` entries), as updated from time to
time, and that a material weakening of those measures requires notice to
the practice.

## 5. Sub-operators

doctr8 may use sub-operators (e.g. its cloud infrastructure provider) only
under a written agreement imposing equivalent obligations, and remains
responsible for their compliance. [List current sub-operators: cloud
hosting provider, any SMS/WhatsApp/email provider used for reminders.]

## 6. [Commercial terms — not drafted here]

*Term, fees, termination, liability, indemnities, dispute resolution,
governing law. A lawyer needs to draft these for doctr8's actual
commercial model.*

---

Signed for the practice: ________________________ Date: __________

Signed for doctr8: ________________________ Date: __________
