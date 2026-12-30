use chrono::Utc;
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{
        BankLineFilter, BankLineResponse, CashUpQuery, CashUpResponse, CashUpSummary,
        CloseCashUpRequest, ImportResult, ManualBankMatchRequest,
    },
    provider::{BankStatementSource, StubBankStatementSource},
    repository as repo,
};
use crate::{
    common::{
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
        ws::{Event, EventBus, EventKind},
    },
    modules::billing::{today, transactions},
};

#[derive(Clone)]
pub struct CashupService {
    pool: PgPool,
    bus: EventBus,
    source: StubBankStatementSource,
}

impl CashupService {
    pub fn new(pool: PgPool, bus: EventBus) -> Self {
        Self {
            pool,
            bus,
            source: StubBankStatementSource,
        }
    }

    pub async fn summary(&self, actor: &TenantUser, q: CashUpQuery) -> AppResult<CashUpSummary> {
        let t = actor.tenant_id;
        let business_date = q.date.unwrap_or_else(today);
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if !transactions::repository::location_exists(&mut tx, t, q.location_id).await? {
            return Err(AppError::NotFound("location"));
        }
        let expected = repo::expected_totals(&mut tx, t, q.location_id, business_date).await?;
        let closed = repo::find_cashup(&mut tx, t, q.location_id, business_date).await?;
        tx.commit().await?;
        Ok(CashUpSummary {
            location_id: q.location_id,
            business_date,
            expected,
            closed,
        })
    }

    /// Closes the till for a location and day: what was actually counted,
    /// against what the ledger says was taken. Once closed it stands, like
    /// any other posted money record — a miscount is tomorrow's problem,
    /// not an edit of today's.
    pub async fn close(
        &self,
        actor: &TenantUser,
        req: CloseCashUpRequest,
    ) -> AppResult<CashUpResponse> {
        let c = req.validate(today())?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        db::lock(&mut tx, c.location_id).await?;
        if !transactions::repository::location_exists(&mut tx, t, c.location_id).await? {
            return Err(AppError::NotFound("location"));
        }
        if repo::find_cashup(&mut tx, t, c.location_id, c.business_date)
            .await?
            .is_some()
        {
            return Err(AppError::Conflict(
                "This location's cash-up for that day is already closed".into(),
            ));
        }
        let expected = repo::expected_totals(&mut tx, t, c.location_id, c.business_date).await?;
        let counted_total = c.counted.cash_cents + c.counted.card_cents + c.counted.eft_cents;
        let expected_total = expected.cash_cents + expected.card_cents + expected.eft_cents;
        let variance_cents = counted_total - expected_total;
        let out = repo::insert_cashup(
            &mut tx,
            t,
            c.location_id,
            c.business_date,
            c.counted,
            expected,
            variance_cents,
            c.notes.as_deref(),
            actor.user_id,
        )
        .await?;
        self.bus
            .publish(&mut tx, &Event::new(t, EventKind::DashboardChanged, t))
            .await?;
        tx.commit().await?;
        Ok(out)
    }

    /// Fetches the bank's statement for everything still waiting to be
    /// reconciled, and auto-matches what it can by reference, then by
    /// amount and date. What's left goes to the review queue
    /// (`GET /bank-statement-lines?status=unmatched`).
    pub async fn import_bank_statement(&self, actor: &TenantUser) -> AppResult<ImportResult> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let unreconciled = repo::unreconciled_transactions(&mut tx, t).await?;
        let lines = self
            .source
            .fetch(&unreconciled)
            .await
            .map_err(AppError::Internal)?;

        let reference = format!("BANK-{}", Utc::now().format("%Y%m%d%H%M%S%3f"));
        let bank_statement_id =
            repo::insert_statement(&mut tx, t, &reference, actor.user_id).await?;

        let mut matched = 0usize;
        let lines_imported = lines.len();
        for l in &lines {
            let line_id = repo::insert_line(&mut tx, t, bank_statement_id, l).await?;
            let candidate = match &l.reference {
                Some(r) if !r.is_empty() => {
                    repo::find_by_reference(&mut tx, t, l.amount_cents, r).await?
                }
                _ => None,
            };
            let candidate = match candidate {
                Some(c) => Some(c),
                None => repo::find_by_amount_date(&mut tx, t, l.amount_cents, l.txn_date).await?,
            };
            let Some(transaction_id) = candidate else {
                continue;
            };
            repo::mark_matched(&mut tx, t, line_id, transaction_id).await?;
            matched += 1;
        }
        self.bus
            .publish(&mut tx, &Event::new(t, EventKind::DashboardChanged, t))
            .await?;
        tx.commit().await?;
        Ok(ImportResult {
            bank_statement_id,
            lines_imported,
            lines_matched: matched,
            lines_unmatched: lines_imported - matched,
        })
    }

    pub async fn list_lines(
        &self,
        actor: &TenantUser,
        f: BankLineFilter,
    ) -> AppResult<Vec<BankLineResponse>> {
        let status = f.status()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list_lines(&mut tx, actor.tenant_id, status).await?;
        tx.commit().await?;
        Ok(rows)
    }

    /// Links an unmatched line to the transaction a person has worked out
    /// it belongs to. No money moves — the transaction is already posted.
    pub async fn manual_match(
        &self,
        actor: &TenantUser,
        id: Uuid,
        req: ManualBankMatchRequest,
    ) -> AppResult<BankLineResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let line = repo::find_line(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("bank statement line"))?;
        if line.status != "unmatched" {
            return Err(AppError::Conflict(format!(
                "This line is already {}",
                line.status
            )));
        }
        if !repo::transaction_exists_unmatched(&mut tx, t, req.transaction_id).await? {
            return Err(AppError::validation(
                "That transaction doesn't exist, or is already reconciled against another line",
            ));
        }
        repo::mark_matched(&mut tx, t, id, req.transaction_id).await?;
        let out = repo::find_line(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("bank statement line"))?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn ignore_line(&self, actor: &TenantUser, id: Uuid) -> AppResult<BankLineResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if repo::mark_ignored(&mut tx, t, id).await? == 0 {
            let exists = repo::find_line(&mut tx, t, id).await?;
            return Err(match exists {
                Some(l) => AppError::Conflict(format!("This line is already {}", l.status)),
                None => AppError::NotFound("bank statement line"),
            });
        }
        let out = repo::find_line(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("bank statement line"))?;
        tx.commit().await?;
        Ok(out)
    }
}
