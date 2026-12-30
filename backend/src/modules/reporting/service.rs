use std::collections::BTreeMap;

use chrono::{DateTime, Datelike, Duration as ChronoDuration, NaiveDate, Utc};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use super::{
    dto::{
        BucketSize, CashflowPoint, CentsPair, ClaimsFunnel, CompareMode, DayRow, DebtorsAgeing,
        FunnelStage, KpiSet, MetricTotals, PeriodInfo, Range, RatePair, RegistrationsPoint,
        RejectionReason, RevenueItem, TariffRevenueParams, icd10_chapter, rate_pct,
    },
    repository as repo,
};
use crate::{
    common::{
        auth::TenantUser,
        db::{self, Scope},
        error::{AppError, AppResult},
    },
    modules::billing::{
        self,
        statements::{dto::Ageing, service as statements_service},
        transactions::dto::{Bucket, TxnKind},
    },
};

#[derive(Clone)]
pub struct ReportingService {
    pool: PgPool,
}

impl ReportingService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn kpis(
        &self,
        actor: &TenantUser,
        range: Range,
        compare: CompareMode,
    ) -> AppResult<KpiSet> {
        let t = actor.tenant_id;
        let (cmp_from, cmp_to) = compare.comparison_range(range.from, range.to);
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        let current =
            totals_for_range(&mut tx, t, range.practitioner_id, range.from, range.to).await?;
        let comparison =
            totals_for_range(&mut tx, t, range.practitioner_id, cmp_from, cmp_to).await?;
        let current_ageing = ageing_as_of(&mut tx, t, range.practitioner_id, range.to).await?;
        let comparison_ageing = ageing_as_of(&mut tx, t, range.practitioner_id, cmp_to).await?;

        tx.commit().await?;

        // Bands 3..7 are "90", "120", "150", "180+" (statements::dto::BANDS).
        let over_90 = |a: &Ageing| a.total[3..].iter().sum::<i64>();

        Ok(KpiSet {
            collected_cents: CentsPair {
                current: current.collected_cents(),
                comparison: comparison.collected_cents(),
            },
            billed_cents: CentsPair {
                current: current.billed_cents,
                comparison: comparison.billed_cents,
            },
            collection_rate_pct: RatePair {
                current: rate_pct(current.collected_cents(), current.billed_cents),
                comparison: rate_pct(comparison.collected_cents(), comparison.billed_cents),
            },
            debtors_over_90_cents: CentsPair {
                current: over_90(&current_ageing),
                comparison: over_90(&comparison_ageing),
            },
            claim_rejection_rate_pct: RatePair {
                current: rate_pct(
                    current.claims_rejected,
                    current.claims_accepted + current.claims_rejected,
                ),
                comparison: rate_pct(
                    comparison.claims_rejected,
                    comparison.claims_accepted + comparison.claims_rejected,
                ),
            },
            period: PeriodInfo {
                from: range.from,
                to: range.to,
                comparison_from: cmp_from,
                comparison_to: cmp_to,
            },
        })
    }

    pub async fn cashflow(
        &self,
        actor: &TenantUser,
        range: Range,
        bucket: BucketSize,
    ) -> AppResult<Vec<CashflowPoint>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let points = series(
            &mut tx,
            actor.tenant_id,
            range.practitioner_id,
            range.from,
            range.to,
            bucket,
        )
        .await?;
        tx.commit().await?;
        Ok(points
            .into_iter()
            .map(|(bucket_start, t)| CashflowPoint {
                bucket_start,
                collected_scheme_cents: t.collected_scheme_cents,
                collected_patient_cents: t.collected_patient_cents,
                billed_cents: t.billed_cents,
            })
            .collect())
    }

    pub async fn registrations(
        &self,
        actor: &TenantUser,
        range: Range,
        bucket: BucketSize,
    ) -> AppResult<Vec<RegistrationsPoint>> {
        if range.practitioner_id.is_some() {
            return Err(AppError::validation(
                "Patient registrations aren't attributed to a practitioner",
            ));
        }
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let points = series(&mut tx, actor.tenant_id, None, range.from, range.to, bucket).await?;
        tx.commit().await?;
        Ok(points
            .into_iter()
            .map(|(bucket_start, t)| RegistrationsPoint {
                bucket_start,
                new_patient_files: t.new_patient_files.unwrap_or(0),
                new_dependants: t.new_dependants.unwrap_or(0),
            })
            .collect())
    }

    pub async fn debtors_ageing(
        &self,
        actor: &TenantUser,
        as_of: NaiveDate,
        practitioner_id: Option<Uuid>,
    ) -> AppResult<DebtorsAgeing> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let ageing = ageing_as_of(&mut tx, actor.tenant_id, practitioner_id, as_of).await?;
        tx.commit().await?;
        Ok(DebtorsAgeing { as_of, ageing })
    }

    pub async fn claims_funnel(&self, actor: &TenantUser, range: Range) -> AppResult<ClaimsFunnel> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::claims_funnel(
            &mut tx,
            actor.tenant_id,
            range.practitioner_id,
            range.from,
            range.to,
        )
        .await?;
        tx.commit().await?;

        let mut funnel = ClaimsFunnel::default();
        let mut submitted = FunnelStage::default();
        for (status, count, cents) in rows {
            submitted.count += count;
            submitted.cents += cents;
            let stage = match status.as_str() {
                "accepted" => &mut funnel.accepted,
                "rejected" => &mut funnel.rejected,
                "paid" => &mut funnel.paid,
                _ => continue,
            };
            stage.count += count;
            stage.cents += cents;
        }
        funnel.submitted = submitted;
        Ok(funnel)
    }

    pub async fn rejection_reasons(
        &self,
        actor: &TenantUser,
        range: Range,
        limit: i64,
    ) -> AppResult<Vec<RejectionReason>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::rejection_reasons(
            &mut tx,
            actor.tenant_id,
            range.practitioner_id,
            range.from,
            range.to,
            limit.clamp(1, 50),
        )
        .await?;
        tx.commit().await?;
        Ok(rows)
    }

    /// Needs `reports.financial`, checked by the handler's extractor —
    /// unlike the other three revenue breakdowns, which only need `reports.view`.
    pub async fn revenue_by_practitioner(
        &self,
        actor: &TenantUser,
        from: NaiveDate,
        to: NaiveDate,
    ) -> AppResult<Vec<RevenueItem>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::revenue_by_practitioner(&mut tx, actor.tenant_id, from, to).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn revenue_by_medical_aid(
        &self,
        actor: &TenantUser,
        range: Range,
    ) -> AppResult<Vec<RevenueItem>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::revenue_by_medical_aid(
            &mut tx,
            actor.tenant_id,
            range.practitioner_id,
            range.from,
            range.to,
        )
        .await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn revenue_by_tariff(
        &self,
        actor: &TenantUser,
        params: TariffRevenueParams,
    ) -> AppResult<Vec<RevenueItem>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::revenue_by_tariff(
            &mut tx,
            actor.tenant_id,
            params.range.practitioner_id,
            params.range.from,
            params.range.to,
            params.limit,
        )
        .await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn revenue_by_icd10_chapter(
        &self,
        actor: &TenantUser,
        range: Range,
    ) -> AppResult<Vec<RevenueItem>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let codes = repo::revenue_by_icd10_code(
            &mut tx,
            actor.tenant_id,
            range.practitioner_id,
            range.from,
            range.to,
        )
        .await?;
        tx.commit().await?;

        let mut by_chapter: BTreeMap<&'static str, (&'static str, i64)> = BTreeMap::new();
        for (code, cents) in codes {
            let (number, name) = icd10_chapter(&code);
            let entry = by_chapter.entry(number).or_insert((name, 0));
            entry.1 += cents;
        }
        let mut items: Vec<RevenueItem> = by_chapter
            .into_iter()
            .map(|(number, (name, cents))| RevenueItem {
                id: None,
                code: Some(number.to_owned()),
                label: name.to_owned(),
                billed_cents: cents,
            })
            .collect();
        items.sort_by_key(|i| std::cmp::Reverse(i.billed_cents));
        Ok(items)
    }
}

/// History (from the rollup) for days before today, plus a live-computed
/// row for today if the range reaches that far — so "today" is always
/// exact, never stale by a missed or late rollup run.
async fn totals_for_range(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    from: NaiveDate,
    to: NaiveDate,
) -> AppResult<MetricTotals> {
    let mut totals = MetricTotals::default();
    for row in day_rows_for_range(conn, tenant_id, practitioner_id, from, to).await? {
        totals.add_assign(&row);
    }
    Ok(totals)
}

async fn day_rows_for_range(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    from: NaiveDate,
    to: NaiveDate,
) -> AppResult<Vec<DayRow>> {
    let today = billing::today();
    let history_to = to.min(today - ChronoDuration::days(1));
    let mut rows = if from <= history_to {
        repo::history_rows(conn, tenant_id, practitioner_id, from, history_to).await?
    } else {
        Vec::new()
    };
    if to >= today && from <= today {
        rows.push(repo::day_metrics(conn, tenant_id, practitioner_id, today).await?);
    }
    Ok(rows)
}

async fn series(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    from: NaiveDate,
    to: NaiveDate,
    bucket: BucketSize,
) -> AppResult<Vec<(NaiveDate, MetricTotals)>> {
    let rows = day_rows_for_range(conn, tenant_id, practitioner_id, from, to).await?;
    let mut buckets: BTreeMap<NaiveDate, MetricTotals> = BTreeMap::new();
    for row in rows {
        buckets
            .entry(bucket_start(row.metric_date, bucket))
            .or_default()
            .add_assign(&row);
    }
    Ok(buckets.into_iter().collect())
}

fn bucket_start(date: NaiveDate, bucket: BucketSize) -> NaiveDate {
    match bucket {
        BucketSize::Day => date,
        BucketSize::Week => {
            date - ChronoDuration::days(i64::from(date.weekday().num_days_from_monday()))
        }
        BucketSize::Month => NaiveDate::from_ymd_opt(date.year(), date.month(), 1)
            .expect("month/year from a real date is valid"),
    }
}

async fn ageing_as_of(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    as_of: NaiveDate,
) -> AppResult<Ageing> {
    use crate::modules::billing::statements::dto::LedgerRow;

    let db_rows = repo::tenant_ledger(conn, tenant_id, practitioner_id, as_of).await?;
    let rows: Vec<LedgerRow> = db_rows
        .into_iter()
        .map(|r| {
            Ok(LedgerRow {
                transaction_id: r.transaction_id,
                kind: TxnKind::from_db(&r.kind)?,
                txn_date: r.txn_date,
                reference: r.reference,
                receipt_no: r.receipt_no,
                notes: r.notes,
                reason_name: r.reason_name,
                payment_method: r.payment_method,
                reverses: r.reverses_transaction_id,
                reversed_on: r.reversed_on,
                invoice_id: r.invoice_id,
                bucket: r.bucket.as_deref().map(Bucket::from_db).transpose()?,
                amount_cents: r.amount_cents.unwrap_or(0),
                age_from: r.age_from,
            })
        })
        .collect::<anyhow::Result<Vec<_>>>()?;
    Ok(statements_service::ageing(as_of, &rows))
}

// -----------------------------------------------------------------------------
// Nightly rollup
// -----------------------------------------------------------------------------

/// Computes and upserts `day`'s numbers for one tenant: one row per active
/// practice provider, plus the practice-wide total row.
pub async fn rollup_tenant_day(pool: &PgPool, tenant_id: Uuid, day: NaiveDate) -> AppResult<()> {
    let mut tx = db::begin(
        pool,
        Scope {
            user_id: None,
            tenant_id: Some(tenant_id),
        },
    )
    .await?;
    for provider_id in repo::practice_provider_ids(&mut tx, tenant_id).await? {
        let row = repo::day_metrics(&mut tx, tenant_id, Some(provider_id), day).await?;
        repo::upsert_practitioner_metric(&mut tx, tenant_id, provider_id, &row).await?;
    }
    let total = repo::day_metrics(&mut tx, tenant_id, None, day).await?;
    repo::upsert_practice_metric(&mut tx, tenant_id, &total).await?;
    tx.commit().await?;
    Ok(())
}

async fn rollup_all_tenants(pool: &PgPool, day: NaiveDate) {
    let tenant_ids = {
        let mut conn = match pool.acquire().await {
            Ok(c) => c,
            Err(err) => {
                tracing::error!(%err, "daily_metric rollup: couldn't acquire a connection to list tenants");
                return;
            }
        };
        match repo::all_tenant_ids(&mut conn).await {
            Ok(ids) => ids,
            Err(err) => {
                tracing::error!(%err, "daily_metric rollup: couldn't list tenants");
                return;
            }
        }
    };
    for tenant_id in tenant_ids {
        if let Err(err) = rollup_tenant_day(pool, tenant_id, day).await {
            tracing::error!(%tenant_id, %day, %err, "daily_metric rollup failed for tenant");
        }
    }
}

/// Runs for the rest of the process's life: rolls up yesterday for every
/// tenant once at startup (in case the last run was missed), then again
/// once after every local midnight.
pub async fn run_nightly_rollup_loop(pool: PgPool) {
    rollup_all_tenants(&pool, billing::today() - ChronoDuration::days(1)).await;
    loop {
        tokio::time::sleep(duration_until_next_sa_midnight(Utc::now())).await;
        rollup_all_tenants(&pool, billing::today() - ChronoDuration::days(1)).await;
    }
}

fn duration_until_next_sa_midnight(now: DateTime<Utc>) -> std::time::Duration {
    let sa_now = now + ChronoDuration::hours(2);
    let next_sa_midnight = (sa_now.date_naive() + ChronoDuration::days(1))
        .and_hms_opt(0, 0, 0)
        .expect("midnight is valid");
    let next_utc_midnight = next_sa_midnight - ChronoDuration::hours(2);
    (next_utc_midnight - now.naive_utc())
        .to_std()
        .unwrap_or(std::time::Duration::from_secs(60))
}

#[cfg(test)]
mod tests {
    use chrono::TimeZone;

    use super::*;

    #[test]
    fn bucket_start_day_is_identity() {
        let d = NaiveDate::from_ymd_opt(2026, 3, 11).unwrap();
        assert_eq!(bucket_start(d, BucketSize::Day), d);
    }

    #[test]
    fn bucket_start_week_is_monday() {
        let wed = NaiveDate::from_ymd_opt(2026, 3, 11).unwrap(); // a Wednesday
        assert_eq!(
            bucket_start(wed, BucketSize::Week),
            NaiveDate::from_ymd_opt(2026, 3, 9).unwrap()
        );
    }

    #[test]
    fn bucket_start_month_is_the_first() {
        let d = NaiveDate::from_ymd_opt(2026, 3, 27).unwrap();
        assert_eq!(
            bucket_start(d, BucketSize::Month),
            NaiveDate::from_ymd_opt(2026, 3, 1).unwrap()
        );
    }

    #[test]
    fn sleeps_until_sa_midnight_not_utc_midnight() {
        // 2026-03-11 23:00 UTC = 2026-03-12 01:00 SAST — already past SA
        // midnight, so the next one is 2026-03-12 22:00 UTC (= 2026-03-13 00:00 SAST).
        let now = Utc.with_ymd_and_hms(2026, 3, 11, 23, 0, 0).unwrap();
        let sleep_for = duration_until_next_sa_midnight(now);
        let expected = Utc.with_ymd_and_hms(2026, 3, 12, 22, 0, 0).unwrap() - now;
        assert_eq!(sleep_for, expected.to_std().unwrap());
    }
}
