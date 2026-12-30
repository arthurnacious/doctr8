use chrono::Datelike;
use sqlx::PgPool;

use super::{
    dto::{
        AdjustmentRow, BalanceCheckResult, CollectionsRow, JOURNAL_PAGE_SIZE, JournalPage,
        KindTotal, LedgerClose, OutstandingSummary, Range, ValidClose,
    },
    repository as repo,
};
use crate::{
    common::{
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
    },
    modules::billing::today,
};

#[derive(Clone)]
pub struct LedgerService {
    pool: PgPool,
}

impl LedgerService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn balance_check(&self, actor: &TenantUser) -> AppResult<BalanceCheckResult> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let accounts_checked = repo::count_accounts_with_entries(&mut tx, actor.tenant_id).await?;
        let discrepancies = repo::balance_check(&mut tx, actor.tenant_id).await?;
        tx.commit().await?;
        Ok(BalanceCheckResult {
            as_of: today(),
            accounts_checked,
            discrepancies,
        })
    }

    pub async fn kinds_summary(
        &self,
        actor: &TenantUser,
        range: Range,
    ) -> AppResult<Vec<KindTotal>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::kinds_summary(&mut tx, actor.tenant_id, range.from, range.to).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn journal(
        &self,
        actor: &TenantUser,
        range: Range,
        page: i64,
    ) -> AppResult<JournalPage> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let (items, total) = repo::journal_page(
            &mut tx,
            actor.tenant_id,
            range.from,
            range.to,
            page,
            JOURNAL_PAGE_SIZE,
        )
        .await?;
        tx.commit().await?;
        Ok(JournalPage {
            items,
            total,
            page,
            page_size: JOURNAL_PAGE_SIZE,
        })
    }

    pub async fn collections(
        &self,
        actor: &TenantUser,
        range: Range,
    ) -> AppResult<Vec<CollectionsRow>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::collections(&mut tx, actor.tenant_id, range.from, range.to).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn outstanding(
        &self,
        actor: &TenantUser,
        as_of: Option<chrono::NaiveDate>,
    ) -> AppResult<OutstandingSummary> {
        let as_of = as_of.unwrap_or_else(today);
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let (medical_aid_cents, patient_cents) =
            repo::outstanding_totals(&mut tx, actor.tenant_id, as_of).await?;
        tx.commit().await?;
        Ok(OutstandingSummary {
            as_of,
            medical_aid_cents,
            patient_cents,
        })
    }

    pub async fn adjustments(
        &self,
        actor: &TenantUser,
        range: Range,
    ) -> AppResult<Vec<AdjustmentRow>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::adjustments(&mut tx, actor.tenant_id, range.from, range.to).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn list_closes(&self, actor: &TenantUser) -> AppResult<Vec<LedgerClose>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list_closes(&mut tx, actor.tenant_id).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn close(&self, actor: &TenantUser, c: ValidClose) -> AppResult<LedgerClose> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        if let Some(prior) = repo::closed_through(&mut tx, actor.tenant_id).await?
            && c.period_end <= prior
        {
            return Err(AppError::Conflict(format!(
                "The ledger is already closed through {prior}"
            )));
        }

        let from = c.period_end.with_day(1).expect("day 1 is always valid");
        let (invoiced_cents, collected_cents, written_off_cents) =
            repo::invoiced_and_written_off(&mut tx, actor.tenant_id, from, c.period_end).await?;
        let (outstanding_medical_aid_cents, outstanding_patient_cents) =
            repo::outstanding_totals(&mut tx, actor.tenant_id, c.period_end).await?;

        let close = repo::insert_close(
            &mut tx,
            actor.tenant_id,
            c.period_end,
            invoiced_cents,
            collected_cents,
            written_off_cents,
            outstanding_medical_aid_cents,
            outstanding_patient_cents,
            actor.user_id,
        )
        .await?;

        tx.commit().await?;
        Ok(close)
    }
}
