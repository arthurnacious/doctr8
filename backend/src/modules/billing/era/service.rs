use chrono::Utc;
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{EraLineFilter, EraLineResponse, ImportResult, ManualMatchRequest},
    repository as repo,
    source::{RemittanceSource, StubRemittanceSource},
};
use crate::{
    common::{
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
        ws::{Event, EventBus, EventKind},
    },
    modules::billing::{
        claims, today,
        transactions::{
            self,
            dto::{Bucket, Entry, NewTransaction, TxnKind},
        },
    },
};

#[derive(Clone)]
pub struct EraService {
    pool: PgPool,
    bus: EventBus,
    source: StubRemittanceSource,
}

impl EraService {
    pub fn new(pool: PgPool, bus: EventBus) -> Self {
        Self {
            pool,
            bus,
            source: StubRemittanceSource,
        }
    }

    /// Fetches the scheme's ERA for everything the practice is waiting to
    /// be paid for, and auto-matches what it can. What's left goes to the
    /// review queue (`GET /era-lines?status=unmatched`).
    pub async fn import(&self, actor: &TenantUser, scheme_id: Uuid) -> AppResult<ImportResult> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if !transactions::repository::scheme_exists(&mut tx, scheme_id).await? {
            return Err(AppError::NotFound("medical scheme"));
        }
        let claims = repo::claims_awaiting_payment(&mut tx, t, scheme_id).await?;
        if claims.is_empty() {
            return Err(AppError::Conflict(
                "Nothing to import: no claims on this scheme are awaiting payment".into(),
            ));
        }
        let reference = format!("ERA-{}", Utc::now().format("%Y%m%d%H%M%S%3f"));
        let received_date = today();
        let era = self
            .source
            .remit(reference.clone(), received_date, &claims)
            .await
            .map_err(AppError::Internal)?;
        let total_cents: i64 = era.lines.iter().map(|l| l.paid_cents).sum();
        if total_cents <= 0 {
            return Err(AppError::Conflict(
                "Nothing was paid in this remittance".into(),
            ));
        }

        let remittance_id = sqlx::query_scalar::<_, Uuid>(
            "INSERT INTO remittances (tenant_id, scheme_id, reference, received_date, total_cents, source, created_by)
             VALUES ($1, $2, $3, $4, $5, 'era_import', $6) RETURNING id",
        )
        .bind(t)
        .bind(scheme_id)
        .bind(&reference)
        .bind(received_date)
        .bind(total_cents)
        .bind(actor.user_id)
        .fetch_one(&mut *tx)
        .await?;
        self.bus
            .publish(
                &mut tx,
                &Event::new(t, EventKind::RemittanceReceived, remittance_id),
            )
            .await?;

        let mut matched = 0usize;
        let lines_imported = era.lines.len();
        for l in &era.lines {
            let line_id = repo::insert_line(&mut tx, t, remittance_id, l).await?;
            if l.paid_cents <= 0 {
                continue;
            }
            let candidate = match &l.switch_reference {
                Some(sref) => repo::find_by_switch_reference(&mut tx, t, scheme_id, sref).await?,
                None => None,
            };
            let candidate = match candidate {
                Some(c) => Some(c),
                None => match &l.member_number {
                    Some(member) => {
                        repo::find_by_member_and_line(
                            &mut tx,
                            t,
                            scheme_id,
                            member,
                            &l.tariff_code,
                            l.service_date,
                        )
                        .await?
                    }
                    None => None,
                },
            };
            let Some(candidate) = candidate else { continue };

            let n = NewTransaction {
                reference: Some(reference.clone()),
                remittance_id: Some(remittance_id),
                invoice_id: Some(candidate.invoice_id),
                entries: vec![Entry {
                    invoice_id: Some(candidate.invoice_id),
                    bucket: Bucket::MedicalAid,
                    amount_cents: -l.paid_cents,
                }],
                ..NewTransaction::new(
                    candidate.account_id,
                    TxnKind::Remittance,
                    received_date,
                    l.paid_cents,
                )
            };
            let txn_id = transactions::service::post(&mut tx, t, actor.user_id, &n).await?;
            repo::mark_matched(
                &mut tx,
                t,
                line_id,
                candidate.invoice_id,
                candidate.invoice_line_id,
                txn_id,
            )
            .await?;
            matched += 1;

            let due = transactions::repository::invoice_due(&mut tx, t, candidate.invoice_id)
                .await?
                .map(|d| d.medical_aid_cents)
                .unwrap_or(0);
            if let Some(event) =
                claims::service::claim_paid(&mut tx, t, candidate.invoice_id, due).await?
            {
                self.bus
                    .publish(&mut tx, &event.account(candidate.account_id))
                    .await?;
            }
            self.bus
                .publish(
                    &mut tx,
                    &Event::new(t, EventKind::RemittanceAllocated, remittance_id)
                        .account(candidate.account_id),
                )
                .await?;
            self.bus
                .publish(&mut tx, &Event::balance_changed(t, candidate.account_id))
                .await?;
        }
        self.bus
            .publish(&mut tx, &Event::new(t, EventKind::DashboardChanged, t))
            .await?;
        tx.commit().await?;
        Ok(ImportResult {
            remittance_id,
            lines_imported,
            lines_matched: matched,
            lines_unmatched: lines_imported - matched,
        })
    }

    pub async fn list_lines(
        &self,
        actor: &TenantUser,
        f: EraLineFilter,
    ) -> AppResult<Vec<EraLineResponse>> {
        let status = f.status()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list_lines(
            &mut tx,
            actor.tenant_id,
            status,
            f.limit.unwrap_or(50).clamp(1, 200),
        )
        .await?;
        tx.commit().await?;
        Ok(rows)
    }

    /// Match one unmatched line by hand: pick the account and invoice it
    /// belongs to. Posts and progresses the claim exactly like an
    /// automatic match.
    pub async fn manual_match(
        &self,
        actor: &TenantUser,
        id: Uuid,
        req: ManualMatchRequest,
    ) -> AppResult<EraLineResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        db::lock(&mut tx, req.account_id).await?;

        let line = repo::find_line(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("remittance line"))?;
        if line.status != "unmatched" {
            return Err(AppError::Conflict(format!(
                "This line is already {}",
                line.status
            )));
        }
        let acc = transactions::repository::account_billing(&mut tx, t, req.account_id)
            .await?
            .ok_or(AppError::NotFound("account"))?;
        if acc.scheme_id != Some(line.scheme_id) {
            return Err(AppError::validation(
                "That account isn't on this remittance's scheme",
            ));
        }
        let due = transactions::repository::invoice_dues(&mut tx, t, req.account_id)
            .await?
            .into_iter()
            .find(|d| d.invoice_id == req.invoice_id)
            .ok_or(AppError::NotFound("invoice on this account"))?;
        let remittance = transactions::repository::find_remittance(&mut tx, t, line.remittance_id)
            .await?
            .ok_or(AppError::NotFound("remittance"))?;
        let amount_cents = req.amount_cents.unwrap_or(line.paid_cents);
        if amount_cents <= 0 || amount_cents > due.medical_aid_cents {
            return Err(AppError::validation(
                "The amount must be more than zero and no more than the medical aid owes on that invoice",
            ));
        }
        if amount_cents > remittance.unallocated_cents {
            return Err(AppError::validation(
                "That's more than is left unallocated on the remittance",
            ));
        }
        let txn_date = req.txn_date.unwrap_or(today());

        let n = NewTransaction {
            reference: Some(line.remittance_reference.clone()),
            remittance_id: Some(line.remittance_id),
            invoice_id: Some(req.invoice_id),
            entries: vec![Entry {
                invoice_id: Some(req.invoice_id),
                bucket: Bucket::MedicalAid,
                amount_cents: -amount_cents,
            }],
            ..NewTransaction::new(req.account_id, TxnKind::Remittance, txn_date, amount_cents)
        };
        let txn_id = transactions::service::post(&mut tx, t, actor.user_id, &n).await?;
        repo::mark_matched(&mut tx, t, id, req.invoice_id, None, txn_id).await?;

        let due_after = due.medical_aid_cents - amount_cents;
        if let Some(event) =
            claims::service::claim_paid(&mut tx, t, req.invoice_id, due_after).await?
        {
            self.bus
                .publish(&mut tx, &event.account(req.account_id))
                .await?;
        }
        self.bus
            .publish(
                &mut tx,
                &Event::new(t, EventKind::RemittanceAllocated, line.remittance_id)
                    .account(req.account_id),
            )
            .await?;
        self.bus
            .publish(&mut tx, &Event::balance_changed(t, req.account_id))
            .await?;
        self.bus
            .publish(&mut tx, &Event::new(t, EventKind::DashboardChanged, t))
            .await?;

        let out = repo::find_line(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("remittance line"))?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn ignore_line(&self, actor: &TenantUser, id: Uuid) -> AppResult<EraLineResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if repo::mark_ignored(&mut tx, t, id).await? == 0 {
            let exists = repo::find_line(&mut tx, t, id).await?;
            return Err(match exists {
                Some(l) => AppError::Conflict(format!("This line is already {}", l.status)),
                None => AppError::NotFound("remittance line"),
            });
        }
        let out = repo::find_line(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("remittance line"))?;
        tx.commit().await?;
        Ok(out)
    }
}
