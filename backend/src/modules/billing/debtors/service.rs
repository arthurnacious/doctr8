use std::collections::HashMap;

use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{
        BulkFollowUpRequest, BulkStatementRequest, BulkStatementResult, BulkWriteOffRequest,
        BulkWriteOffResult, DEBTORS_PAGE_SIZE, DebtorRow, DebtorsFilter, DebtorsPage,
        FollowUpRequest, FollowUpResponse, StatementSendFailure, WriteOffSkip,
    },
    provider::{LoggingStatementSender, StatementSender},
    repository as repo,
};
use crate::{
    common::{
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
    },
    modules::billing::{
        statements::{dto::BANDS, service::band},
        today,
        transactions::{
            dto::{Bucket, JournalEntryInput, JournalRequest},
            service::TransactionsService,
        },
    },
};

#[derive(Clone)]
pub struct DebtorsService {
    pool: PgPool,
    transactions: TransactionsService,
    sender: LoggingStatementSender,
}

impl DebtorsService {
    pub fn new(pool: PgPool, transactions: TransactionsService) -> Self {
        Self {
            pool,
            transactions,
            sender: LoggingStatementSender,
        }
    }

    pub async fn list(&self, actor: &TenantUser, filter: DebtorsFilter) -> AppResult<DebtorsPage> {
        let ageing_bucket = filter.ageing_bucket()?;
        let as_of = filter.as_of.unwrap_or_else(today);
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::open_entries(&mut tx, t, as_of).await?;
        let last_payments = repo::last_payment_dates(&mut tx, t).await?;
        tx.commit().await?;

        struct Acc {
            account_no: i64,
            guarantor_name: String,
            scheme_id: Option<Uuid>,
            scheme_name: Option<String>,
            last_statement_at: Option<chrono::DateTime<chrono::Utc>>,
            medical_aid_bands: [i64; 7],
            patient_bands: [i64; 7],
            oldest_due_date: chrono::NaiveDate,
            practitioners: std::collections::HashSet<Uuid>,
        }
        let mut by_account: HashMap<Uuid, Acc> = HashMap::new();
        for r in rows {
            let Ok(bucket) = Bucket::from_db(&r.bucket) else {
                continue;
            };
            let b = band(as_of, r.age_from);
            let acc = by_account.entry(r.account_id).or_insert_with(|| Acc {
                account_no: r.account_no,
                guarantor_name: format!("{} {}", r.guarantor_first_name, r.guarantor_last_name),
                scheme_id: r.scheme_id,
                scheme_name: r.scheme_name.clone(),
                last_statement_at: r.last_statement_at,
                medical_aid_bands: [0; 7],
                patient_bands: [0; 7],
                oldest_due_date: r.age_from,
                practitioners: std::collections::HashSet::new(),
            });
            match bucket {
                Bucket::MedicalAid => acc.medical_aid_bands[b] += r.amount_cents,
                Bucket::Patient => acc.patient_bands[b] += r.amount_cents,
            }
            acc.oldest_due_date = acc.oldest_due_date.min(r.age_from);
            if let Some(p) = r.treating_provider_id {
                acc.practitioners.insert(p);
            }
        }

        let mut items: Vec<DebtorRow> = by_account
            .into_iter()
            .filter_map(|(account_id, acc)| {
                let medical_aid_cents: i64 = acc.medical_aid_bands.iter().sum();
                let patient_cents: i64 = acc.patient_bands.iter().sum();
                let total_cents = medical_aid_cents + patient_cents;
                if total_cents == 0 {
                    return None;
                }
                if let Some(min) = filter.min_balance_cents
                    && total_cents < min
                {
                    return None;
                }
                if filter.patient_portion_only && patient_cents <= 0 {
                    return None;
                }
                if let Some(scheme_id) = filter.scheme_id
                    && acc.scheme_id != Some(scheme_id)
                {
                    return None;
                }
                if let Some(p) = filter.practitioner_id
                    && !acc.practitioners.contains(&p)
                {
                    return None;
                }
                if let Some(b) = ageing_bucket
                    && acc.medical_aid_bands[b] == 0
                    && acc.patient_bands[b] == 0
                {
                    return None;
                }
                Some(DebtorRow {
                    account_id,
                    account_no: acc.account_no,
                    guarantor_name: acc.guarantor_name,
                    scheme_id: acc.scheme_id,
                    scheme_name: acc.scheme_name,
                    medical_aid_cents,
                    patient_cents,
                    total_cents,
                    bands: BANDS,
                    medical_aid_bands: acc.medical_aid_bands,
                    patient_bands: acc.patient_bands,
                    oldest_due_date: acc.oldest_due_date,
                    last_payment_date: last_payments.get(&account_id).copied(),
                    last_statement_at: acc.last_statement_at,
                })
            })
            .collect();
        items.sort_by(|a, b| {
            b.total_cents
                .cmp(&a.total_cents)
                .then(a.account_no.cmp(&b.account_no))
        });

        let total = items.len() as i64;
        let page = filter.page();
        let start = ((page - 1) * DEBTORS_PAGE_SIZE) as usize;
        let items = items
            .into_iter()
            .skip(start)
            .take(DEBTORS_PAGE_SIZE as usize)
            .collect();
        Ok(DebtorsPage {
            items,
            total,
            page,
            page_size: DEBTORS_PAGE_SIZE,
            as_of,
        })
    }

    /// Writes off each account's patient balance, provided it's owed (not a
    /// credit) and at or under the practice's threshold; anything else is
    /// skipped with a reason, not an error, so one odd account doesn't stop
    /// the rest of the batch.
    pub async fn bulk_write_off(
        &self,
        actor: &TenantUser,
        req: BulkWriteOffRequest,
    ) -> AppResult<BulkWriteOffResult> {
        req.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let threshold = repo::write_off_threshold_cents(&mut tx, actor.tenant_id).await?;
        tx.commit().await?;

        let reasons = self.transactions.list_reasons(actor, false).await?;
        let reason = reasons
            .iter()
            .find(|r| r.code == "small_balance_write_off")
            .ok_or(AppError::Internal(anyhow::anyhow!(
                "small_balance_write_off reason type is missing"
            )))?;

        let mut written_off = Vec::new();
        let mut skipped = Vec::new();
        for account_id in req.account_ids {
            let balance = self.transactions.balance(actor, account_id).await?;
            if balance.patient_cents <= 0 {
                skipped.push(WriteOffSkip {
                    account_id,
                    reason: "nothing is owed by the patient".into(),
                });
                continue;
            }
            if balance.patient_cents > threshold {
                skipped.push(WriteOffSkip {
                    account_id,
                    reason: "over the practice's write-off threshold".into(),
                });
                continue;
            }
            self.transactions
                .journal(
                    actor,
                    JournalRequest {
                        account_id,
                        reason_type_id: reason.id,
                        txn_date: None,
                        notes: req.notes.clone(),
                        entries: vec![JournalEntryInput {
                            invoice_id: None,
                            bucket: Bucket::Patient,
                            amount_cents: -balance.patient_cents,
                        }],
                    },
                )
                .await?;
            written_off.push(account_id);
        }
        Ok(BulkWriteOffResult {
            written_off,
            skipped,
        })
    }

    pub async fn bulk_send_statements(
        &self,
        actor: &TenantUser,
        req: BulkStatementRequest,
    ) -> AppResult<BulkStatementResult> {
        req.validate()?;
        let mut sent = Vec::new();
        let mut failed = Vec::new();
        for account_id in req.account_ids {
            match self.sender.send(account_id).await {
                Ok(()) => {
                    let mut tx = db::begin(&self.pool, actor.scope()).await?;
                    repo::touch_last_statement_at(&mut tx, actor.tenant_id, account_id).await?;
                    tx.commit().await?;
                    sent.push(account_id);
                }
                Err(e) => failed.push(StatementSendFailure {
                    account_id,
                    reason: e.to_string(),
                }),
            }
        }
        Ok(BulkStatementResult { sent, failed })
    }

    async fn resolve_assignee(
        &self,
        actor: &TenantUser,
        assigned_to: Option<Uuid>,
    ) -> AppResult<()> {
        if let Some(u) = assigned_to {
            let mut tx = db::begin(&self.pool, actor.scope()).await?;
            let ok = repo::member_exists(&mut tx, actor.tenant_id, u).await?;
            tx.commit().await?;
            if !ok {
                return Err(AppError::NotFound("member"));
            }
        }
        Ok(())
    }

    pub async fn create_followup(
        &self,
        actor: &TenantUser,
        account_id: Uuid,
        req: FollowUpRequest,
    ) -> AppResult<FollowUpResponse> {
        let v = req.validate(today())?;
        self.resolve_assignee(actor, v.assigned_to).await?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        db::lock(&mut tx, account_id).await?;
        let id = repo::insert_followup(
            &mut tx,
            actor.tenant_id,
            account_id,
            actor.user_id,
            &v.note,
            v.next_action_date,
            v.assigned_to,
        )
        .await?;
        let out = repo::find_followup(&mut tx, actor.tenant_id, id)
            .await?
            .ok_or(AppError::NotFound("follow-up"))?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn bulk_create_followups(
        &self,
        actor: &TenantUser,
        req: BulkFollowUpRequest,
    ) -> AppResult<Vec<FollowUpResponse>> {
        let (account_ids, v) = req.validate(today())?;
        self.resolve_assignee(actor, v.assigned_to).await?;
        let mut out = Vec::with_capacity(account_ids.len());
        for account_id in account_ids {
            let mut tx = db::begin(&self.pool, actor.scope()).await?;
            db::lock(&mut tx, account_id).await?;
            let id = repo::insert_followup(
                &mut tx,
                actor.tenant_id,
                account_id,
                actor.user_id,
                &v.note,
                v.next_action_date,
                v.assigned_to,
            )
            .await?;
            let f = repo::find_followup(&mut tx, actor.tenant_id, id)
                .await?
                .ok_or(AppError::NotFound("follow-up"))?;
            tx.commit().await?;
            out.push(f);
        }
        Ok(out)
    }

    pub async fn list_followups_for_account(
        &self,
        actor: &TenantUser,
        account_id: Uuid,
    ) -> AppResult<Vec<FollowUpResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let out = repo::list_followups_for_account(&mut tx, actor.tenant_id, account_id).await?;
        tx.commit().await?;
        Ok(out)
    }

    /// "My follow-ups today": everything open, due today or earlier,
    /// assigned to the caller.
    pub async fn my_followups_today(&self, actor: &TenantUser) -> AppResult<Vec<FollowUpResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let out =
            repo::due_followups(&mut tx, actor.tenant_id, today(), Some(actor.user_id)).await?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn mark_followup_done(
        &self,
        actor: &TenantUser,
        id: Uuid,
    ) -> AppResult<FollowUpResponse> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if repo::mark_followup_done(&mut tx, actor.tenant_id, id).await? == 0 {
            let existing = repo::find_followup(&mut tx, actor.tenant_id, id).await?;
            return Err(match existing {
                Some(_) => AppError::Conflict("This follow-up is already done".into()),
                None => AppError::NotFound("follow-up"),
            });
        }
        let out = repo::find_followup(&mut tx, actor.tenant_id, id)
            .await?
            .ok_or(AppError::NotFound("follow-up"))?;
        tx.commit().await?;
        Ok(out)
    }
}
