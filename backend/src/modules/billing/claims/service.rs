use chrono::{Datelike, NaiveDate};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use super::{
    dto::{
        ClaimDetail, ClaimListItem, ClaimResponse, ClaimStatus, ClaimsFilter, ReverseClaimRequest,
        ValidationIssue, ValidationResult, claim_status_after_payment,
    },
    provider::{StubSwitchProvider, SwitchOutcome, SwitchProvider, SwitchSubmission},
    repository::{self as repo, ValidationContext},
};
use crate::{
    common::{
        auth::TenantUser,
        db,
        error::{AppError, AppResult, on_unique},
        ws::{Event, EventBus, EventKind},
    },
    modules::billing::{
        today,
        transactions::{
            self,
            dto::{NewTransaction, TxnKind},
        },
    },
};

/// The real-world convention this stub recognises: modifier 0009 marks an
/// assistant was on the line, so it must come with an assistant provider.
pub const ASSISTANT_MODIFIER_CODE: &str = "0009";

/// Invoices at or above this total need an authorisation number on file.
/// Hardcoded for now — see docs/DECISIONS.md.
pub const AUTH_REQUIRED_THRESHOLD_CENTS: i64 = 300_000;

const OPEN_CLAIM_UNIQUE: &[(&str, &str)] =
    &[("claims_open_uq", "This invoice already has an open claim")];

#[derive(Clone)]
pub struct ClaimsService {
    pool: PgPool,
    bus: EventBus,
    switch: StubSwitchProvider,
}

impl ClaimsService {
    pub fn new(pool: PgPool, bus: EventBus) -> Self {
        Self {
            pool,
            bus,
            switch: StubSwitchProvider,
        }
    }

    pub async fn get(&self, actor: &TenantUser, id: Uuid) -> AppResult<ClaimDetail> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let out = repo::detail(&mut tx, actor.tenant_id, id)
            .await?
            .ok_or(AppError::NotFound("claim"))?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn list(&self, actor: &TenantUser, f: ClaimsFilter) -> AppResult<Vec<ClaimListItem>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list_rich(&mut tx, actor.tenant_id, &f).await?;
        tx.commit().await?;
        Ok(rows)
    }

    /// Every problem found at once. Moves `draft` -> `ready` when there are
    /// none; otherwise the claim stays `draft` and every issue is reported.
    pub async fn validate(&self, actor: &TenantUser, id: Uuid) -> AppResult<ValidationResult> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let claim = repo::find(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("claim"))?;
        db::lock(&mut tx, claim.account_id).await?;
        let current = ClaimStatus::from_db(&claim.status).map_err(AppError::Internal)?;
        if !matches!(current, ClaimStatus::Draft | ClaimStatus::Ready) {
            return Err(AppError::Conflict(format!(
                "A {} claim can't be validated",
                claim.status
            )));
        }
        let issues = run_validation(&mut tx, t, claim.invoice_id).await?;
        if issues.is_empty() {
            if current == ClaimStatus::Draft {
                repo::set_status(&mut tx, t, id, ClaimStatus::Ready.as_str(), None).await?;
            }
            repo::mark_validated(&mut tx, t, id).await?;
            self.bus
                .publish(
                    &mut tx,
                    &claim_event(
                        t,
                        id,
                        claim.invoice_id,
                        claim.account_id,
                        ClaimStatus::Ready,
                    ),
                )
                .await?;
        } else if current == ClaimStatus::Ready {
            // Something changed since it was last marked ready; back to draft.
            repo::set_status(&mut tx, t, id, ClaimStatus::Draft.as_str(), None).await?;
            self.bus
                .publish(
                    &mut tx,
                    &claim_event(
                        t,
                        id,
                        claim.invoice_id,
                        claim.account_id,
                        ClaimStatus::Draft,
                    ),
                )
                .await?;
        }
        tx.commit().await?;
        Ok(ValidationResult {
            ok: issues.is_empty(),
            issues,
        })
    }

    /// Submits a `ready` claim through the switch provider. The stub
    /// resolves synchronously: acknowledged, then immediately the scheme's
    /// outcome (see provider.rs).
    pub async fn submit(&self, actor: &TenantUser, id: Uuid) -> AppResult<ClaimResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let claim = repo::find(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("claim"))?;
        db::lock(&mut tx, claim.account_id).await?;
        let current = ClaimStatus::from_db(&claim.status).map_err(AppError::Internal)?;
        if current != ClaimStatus::Ready {
            return Err(AppError::Conflict(format!(
                "A claim can't be submitted from {}",
                claim.status
            )));
        }
        // Re-validate as a safety net: the invoice may have changed since.
        let issues = run_validation(&mut tx, t, claim.invoice_id).await?;
        if !issues.is_empty() {
            repo::set_status(&mut tx, t, id, ClaimStatus::Draft.as_str(), None).await?;
            tx.commit().await?;
            return Err(AppError::Conflict(
                "This claim no longer validates; fix it and validate again".into(),
            ));
        }
        let due = transactions::repository::invoice_due(&mut tx, t, claim.invoice_id)
            .await?
            .ok_or(AppError::NotFound("invoice"))?;
        if due.medical_aid_cents <= 0 {
            return Err(AppError::Conflict(
                "Nothing is owed by the medical aid on this invoice".into(),
            ));
        }

        let mut record = NewTransaction::new(
            claim.account_id,
            TxnKind::ClaimSubmitted,
            today(),
            claim.claimed_cents,
        );
        record.invoice_id = Some(claim.invoice_id);
        record.claim_id = Some(id);
        record.reference = Some(format!("INV{}", claim.invoice_no));
        transactions::service::post(&mut tx, t, actor.user_id, &record).await?;

        let membership_number = repo::membership_number_for(&mut tx, t, claim.invoice_id).await?;
        let submission = SwitchSubmission {
            claim_id: id,
            invoice_no: claim.invoice_no,
            claimed_cents: claim.claimed_cents,
            scheme_membership_number: membership_number.unwrap_or_default(),
        };
        let ack = self
            .switch
            .submit(&submission)
            .await
            .map_err(AppError::Internal)?;

        let date = today();
        repo::mark_submitted(&mut tx, t, id, date, &ack.reference).await?;
        self.bus
            .publish(
                &mut tx,
                &claim_event(
                    t,
                    id,
                    claim.invoice_id,
                    claim.account_id,
                    ClaimStatus::Submitted,
                ),
            )
            .await?;
        repo::set_status(&mut tx, t, id, ClaimStatus::Acknowledged.as_str(), None).await?;
        self.bus
            .publish(
                &mut tx,
                &claim_event(
                    t,
                    id,
                    claim.invoice_id,
                    claim.account_id,
                    ClaimStatus::Acknowledged,
                ),
            )
            .await?;

        let final_status = match ack.outcome {
            SwitchOutcome::Accepted => {
                repo::set_status(&mut tx, t, id, ClaimStatus::Accepted.as_str(), None).await?;
                ClaimStatus::Accepted
            }
            SwitchOutcome::PartlyPaid { paid_cents } => {
                repo::set_status(&mut tx, t, id, ClaimStatus::PartlyPaid.as_str(), None).await?;
                let claim_lines = repo::lines_for(&mut tx, t, id).await?;
                let share = paid_cents / (claim_lines.len() as i64).max(1);
                for line in claim_lines {
                    let r = repo::LineResponse {
                        status: "partly_paid",
                        reason_code: None,
                        reason_text: None,
                        paid_cents: Some(share),
                    };
                    repo::set_line_response(&mut tx, t, id, line.invoice_line_id, &r).await?;
                }
                ClaimStatus::PartlyPaid
            }
            SwitchOutcome::Rejected {
                reason_code,
                reason_text,
            } => {
                repo::set_status(
                    &mut tx,
                    t,
                    id,
                    ClaimStatus::Rejected.as_str(),
                    Some(reason_text),
                )
                .await?;
                for line in repo::lines_for(&mut tx, t, id).await? {
                    let r = repo::LineResponse {
                        status: "rejected",
                        reason_code: Some(reason_code),
                        reason_text: Some(reason_text),
                        paid_cents: None,
                    };
                    repo::set_line_response(&mut tx, t, id, line.invoice_line_id, &r).await?;
                }
                ClaimStatus::Rejected
            }
        };
        self.bus
            .publish(
                &mut tx,
                &claim_event(t, id, claim.invoice_id, claim.account_id, final_status),
            )
            .await?;

        let out = repo::find(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("claim"))?;
        tx.commit().await?;
        Ok(out)
    }

    /// After a rejection, creates a fresh claim for the same invoice (the
    /// rejected one is untouched, its history kept).
    pub async fn resubmit(&self, actor: &TenantUser, id: Uuid) -> AppResult<ClaimResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let claim = repo::find(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("claim"))?;
        db::lock(&mut tx, claim.account_id).await?;
        let current = ClaimStatus::from_db(&claim.status).map_err(AppError::Internal)?;
        if current != ClaimStatus::Rejected {
            return Err(AppError::Conflict(
                "Only a rejected claim can be resubmitted".into(),
            ));
        }
        let due = transactions::repository::invoice_due(&mut tx, t, claim.invoice_id)
            .await?
            .ok_or(AppError::NotFound("invoice"))?;
        if due.medical_aid_cents <= 0 {
            return Err(AppError::Conflict(
                "The medical aid is no longer owed anything on this invoice".into(),
            ));
        }
        let new = NewDraftClaim {
            invoice_id: claim.invoice_id,
            account_id: claim.account_id,
            claimed_cents: due.medical_aid_cents,
            resubmission_of: Some(id),
            by: actor.user_id,
        };
        let new_id = create_draft(&mut tx, &self.bus, t, &new).await?;
        let out = repo::find(&mut tx, t, new_id)
            .await?
            .ok_or(AppError::NotFound("claim"))?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn reverse(
        &self,
        actor: &TenantUser,
        id: Uuid,
        req: ReverseClaimRequest,
    ) -> AppResult<ClaimResponse> {
        let reason = super::dto::validate_reversal(req)?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let claim = repo::find(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("claim"))?;
        db::lock(&mut tx, claim.account_id).await?;
        let current = ClaimStatus::from_db(&claim.status).map_err(AppError::Internal)?;
        if current.is_terminal() {
            return Err(AppError::Conflict(format!(
                "A {} claim can't be reversed",
                claim.status
            )));
        }
        repo::set_status(
            &mut tx,
            t,
            id,
            ClaimStatus::Reversed.as_str(),
            Some(&reason),
        )
        .await?;
        self.bus
            .publish(
                &mut tx,
                &claim_event(
                    t,
                    id,
                    claim.invoice_id,
                    claim.account_id,
                    ClaimStatus::Reversed,
                ),
            )
            .await?;
        let out = repo::find(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("claim"))?;
        tx.commit().await?;
        Ok(out)
    }
}

fn claim_event(
    tenant_id: Uuid,
    claim_id: Uuid,
    invoice_id: Uuid,
    account_id: Uuid,
    status: ClaimStatus,
) -> Event {
    Event::new(tenant_id, EventKind::ClaimStatusChanged, claim_id)
        .invoice(invoice_id)
        .account(account_id)
        .status(status.as_str())
}

pub struct NewDraftClaim {
    pub invoice_id: Uuid,
    pub account_id: Uuid,
    pub claimed_cents: i64,
    pub resubmission_of: Option<Uuid>,
    pub by: Uuid,
}

/// Auto-creates a `draft` claim (and its per-line rows) for a freshly
/// posted invoice that has a medical aid portion. Called from
/// `invoices::service::post_invoice`; also used for a resubmission.
pub async fn create_draft(
    tx: &mut PgConnection,
    bus: &EventBus,
    tenant_id: Uuid,
    new: &NewDraftClaim,
) -> AppResult<Uuid> {
    let claim_id = repo::insert_draft(
        tx,
        tenant_id,
        new.invoice_id,
        new.claimed_cents,
        new.resubmission_of,
        new.by,
    )
    .await
    .map_err(on_unique(OPEN_CLAIM_UNIQUE))?;
    let lines =
        crate::modules::billing::invoices::repository::lines(tx, tenant_id, &[new.invoice_id])
            .await?;
    let line_ids: Vec<Uuid> = lines.into_iter().map(|l| l.id).collect();
    repo::insert_lines(tx, tenant_id, claim_id, &line_ids).await?;
    bus.publish(
        tx,
        &claim_event(
            tenant_id,
            claim_id,
            new.invoice_id,
            new.account_id,
            ClaimStatus::Draft,
        ),
    )
    .await?;
    Ok(claim_id)
}

/// After a remittance or payment lands on `invoice_id`, moves its open
/// claim along if the scheme's remaining balance implies it should.
pub async fn claim_paid(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    invoice_id: Uuid,
    medical_aid_due_after: i64,
) -> AppResult<Option<Event>> {
    let Some(claim) = repo::open_claim(conn, tenant_id, invoice_id).await? else {
        return Ok(None);
    };
    let current = ClaimStatus::from_db(&claim.status).map_err(AppError::Internal)?;
    let Some(next) = claim_status_after_payment(current, medical_aid_due_after) else {
        return Ok(None);
    };
    repo::set_status(conn, tenant_id, claim.id, next.as_str(), None).await?;
    Ok(Some(claim_event(
        tenant_id,
        claim.id,
        invoice_id,
        claim.account_id,
        next,
    )))
}

async fn run_validation(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    invoice_id: Uuid,
) -> AppResult<Vec<ValidationIssue>> {
    let Some(ctx) = repo::validation_context(conn, tenant_id, invoice_id).await? else {
        return Err(AppError::NotFound("invoice"));
    };
    let candidates: Vec<(i16, NaiveDate, Option<Uuid>)> = ctx
        .lines
        .iter()
        .map(|l| (l.line_no, l.service_date, l.tariff_code_id))
        .collect();
    let duplicates =
        repo::duplicate_lines(conn, tenant_id, ctx.patient_id, invoice_id, &candidates).await?;
    Ok(validate_pure(&ctx, &duplicates))
}

fn age_on(dob: NaiveDate, on: NaiveDate) -> i32 {
    let mut age = on.year() - dob.year();
    if (on.month(), on.day()) < (dob.month(), dob.day()) {
        age -= 1;
    }
    age
}

fn validate_pure(ctx: &ValidationContext, duplicate_line_nos: &[i16]) -> Vec<ValidationIssue> {
    let mut issues = Vec::new();

    if ctx.membership_id.is_none() {
        issues.push(ValidationIssue::new(
            "no_membership",
            "This account has no medical aid membership to claim from.",
        ));
    }

    if ctx.total_cents >= AUTH_REQUIRED_THRESHOLD_CENTS
        && ctx.authorisation_number.as_deref().unwrap_or("").is_empty()
    {
        issues.push(ValidationIssue::new(
            "authorisation_required",
            format!(
                "Invoices of R{:.2} or more need an authorisation number.",
                AUTH_REQUIRED_THRESHOLD_CENTS as f64 / 100.0
            ),
        ));
    }

    for l in &ctx.lines {
        if let Some(valid_until) = ctx.membership_valid_until
            && l.service_date > valid_until
        {
            issues.push(ValidationIssue::on_line(
                "membership_expired",
                format!(
                    "The membership expired on {valid_until}, before this line's service date."
                ),
                l.line_no,
            ));
        }

        for code in &l.unknown_or_inactive_icd10 {
            issues.push(ValidationIssue::on_line(
                "icd10_inactive",
                format!("{code} is no longer a valid ICD-10 code."),
                l.line_no,
            ));
        }
        for code in &l.inactive_modifiers {
            issues.push(ValidationIssue::on_line(
                "modifier_inactive",
                format!("Modifier {code} is no longer active."),
                l.line_no,
            ));
        }
        if l.has_assistant_modifier && l.assistant_provider_id.is_none() {
            issues.push(ValidationIssue::on_line(
                "modifier_mismatch",
                format!(
                    "Modifier {ASSISTANT_MODIFIER_CODE} needs an assistant provider on the line."
                ),
                l.line_no,
            ));
        }
        if !l.has_assistant_modifier && l.assistant_provider_id.is_some() {
            issues.push(ValidationIssue::on_line("modifier_mismatch", format!("An assistant provider is on the line but modifier {ASSISTANT_MODIFIER_CODE} is missing."), l.line_no));
        }

        for code in &l.icd10 {
            if let Some(required_sex) = &code.sex {
                match ctx.patient_sex.as_deref() {
                    None | Some("unknown") | Some("other") => {
                        issues.push(ValidationIssue::on_line("icd10_sex_unknown", format!("{} is for {required_sex} patients; the patient's sex isn't recorded.", code.code), l.line_no));
                    }
                    Some(s) if s != required_sex => {
                        issues.push(ValidationIssue::on_line(
                            "icd10_sex_mismatch",
                            format!("{} is for {required_sex} patients only.", code.code),
                            l.line_no,
                        ));
                    }
                    _ => {}
                }
            }
            if code.min_age_years.is_some() || code.max_age_years.is_some() {
                match ctx.patient_dob {
                    None => {
                        issues.push(ValidationIssue::on_line(
                            "icd10_age_unknown",
                            format!(
                                "{} has an age range; the patient's date of birth isn't recorded.",
                                code.code
                            ),
                            l.line_no,
                        ));
                    }
                    Some(dob) => {
                        let age = age_on(dob, l.service_date);
                        let min = code.min_age_years.unwrap_or(0) as i32;
                        let max = code.max_age_years.map(|m| m as i32);
                        if age < min || max.is_some_and(|m| age > m) {
                            issues.push(ValidationIssue::on_line(
                                "icd10_age_mismatch",
                                format!(
                                    "{} is for ages {}-{}; the patient is {age}.",
                                    code.code,
                                    min,
                                    max.map_or("...".to_string(), |m| m.to_string())
                                ),
                                l.line_no,
                            ));
                        }
                    }
                }
            }
        }
    }

    for line_no in duplicate_line_nos {
        issues.push(ValidationIssue::on_line(
            "duplicate_claim",
            "Another open claim already covers this patient, code and date.",
            *line_no,
        ));
    }

    issues
}

#[cfg(test)]
mod tests {
    use super::super::repository::{ValidationIcd10, ValidationLine};
    use super::*;

    fn ctx() -> ValidationContext {
        ValidationContext {
            patient_id: Uuid::nil(),
            total_cents: 50_000,
            authorisation_number: None,
            membership_id: Some(Uuid::nil()),
            membership_valid_until: None,
            patient_sex: Some("female".into()),
            patient_dob: NaiveDate::from_ymd_opt(1990, 1, 1),
            lines: vec![ValidationLine {
                line_no: 1,
                service_date: NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(),
                tariff_code_id: None,
                assistant_provider_id: None,
                has_assistant_modifier: false,
                icd10: vec![],
                unknown_or_inactive_icd10: vec![],
                inactive_modifiers: vec![],
            }],
        }
    }

    #[test]
    fn clean_claim_has_no_issues() {
        assert!(validate_pure(&ctx(), &[]).is_empty());
    }

    #[test]
    fn flags_a_missing_membership() {
        let mut c = ctx();
        c.membership_id = None;
        let issues = validate_pure(&c, &[]);
        assert!(issues.iter().any(|i| i.code == "no_membership"));
    }

    #[test]
    fn flags_an_expired_membership_on_the_service_date() {
        let mut c = ctx();
        c.membership_valid_until = NaiveDate::from_ymd_opt(2025, 12, 31);
        let issues = validate_pure(&c, &[]);
        assert!(issues.iter().any(|i| i.code == "membership_expired"));
    }

    #[test]
    fn flags_a_large_invoice_with_no_authorisation() {
        let mut c = ctx();
        c.total_cents = AUTH_REQUIRED_THRESHOLD_CENTS;
        let issues = validate_pure(&c, &[]);
        assert!(issues.iter().any(|i| i.code == "authorisation_required"));
        c.authorisation_number = Some("AUTH1".into());
        assert!(validate_pure(&c, &[]).is_empty());
    }

    #[test]
    fn flags_an_assistant_modifier_without_an_assistant() {
        let mut c = ctx();
        c.lines[0].has_assistant_modifier = true;
        let issues = validate_pure(&c, &[]);
        assert!(issues.iter().any(|i| i.code == "modifier_mismatch"));
    }

    #[test]
    fn flags_icd10_sex_and_age_mismatches() {
        let mut c = ctx();
        c.lines[0].icd10 = vec![ValidationIcd10 {
            code: "O80".into(),
            sex: Some("female".into()),
            min_age_years: Some(12),
            max_age_years: Some(55),
        }];
        assert!(validate_pure(&c, &[]).is_empty(), "fits: female, age 36");

        c.patient_sex = Some("male".into());
        assert!(
            validate_pure(&c, &[])
                .iter()
                .any(|i| i.code == "icd10_sex_mismatch")
        );

        c.patient_sex = Some("female".into());
        c.patient_dob = NaiveDate::from_ymd_opt(2020, 1, 1);
        assert!(
            validate_pure(&c, &[])
                .iter()
                .any(|i| i.code == "icd10_age_mismatch")
        );
    }

    #[test]
    fn flags_a_duplicate_claim() {
        let issues = validate_pure(&ctx(), &[1]);
        assert!(
            issues
                .iter()
                .any(|i| i.code == "duplicate_claim" && i.line_no == Some(1))
        );
    }

    #[test]
    fn claim_events_carry_ids_and_status_only() {
        let e = claim_event(
            Uuid::nil(),
            Uuid::from_u128(1),
            Uuid::from_u128(2),
            Uuid::from_u128(3),
            ClaimStatus::Rejected,
        );
        assert_eq!(
            (e.kind, e.id, e.invoice_id, e.account_id),
            (
                EventKind::ClaimStatusChanged,
                Uuid::from_u128(1),
                Some(Uuid::from_u128(2)),
                Some(Uuid::from_u128(3))
            )
        );
        assert_eq!(e.status.as_deref(), Some("rejected"));
    }
}
