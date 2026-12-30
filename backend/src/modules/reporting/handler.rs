use axum::{
    Json,
    extract::{Query, State},
};

use super::{
    dto::{
        AsOfQuery, DebtorsAgeing, KpiQuery, KpiSet, RangeQuery, RejectionReason,
        RejectionReasonsQuery, RevenueItem, SeriesQuery, TariffRevenueQuery,
    },
    service::ReportingService,
};
use crate::{
    common::{error::AppResult, guard::Require, permission::perm},
    modules::billing,
};

pub async fn kpis(
    State(svc): State<ReportingService>,
    auth: Require<perm::ReportsView>,
    Query(q): Query<KpiQuery>,
) -> AppResult<Json<KpiSet>> {
    let (range, compare) = q.validate()?;
    Ok(Json(svc.kpis(&auth, range, compare).await?))
}

pub async fn cashflow(
    State(svc): State<ReportingService>,
    auth: Require<perm::ReportsView>,
    Query(q): Query<SeriesQuery>,
) -> AppResult<Json<Vec<super::dto::CashflowPoint>>> {
    let (range, bucket) = q.validate()?;
    Ok(Json(svc.cashflow(&auth, range, bucket).await?))
}

pub async fn registrations(
    State(svc): State<ReportingService>,
    auth: Require<perm::ReportsView>,
    Query(q): Query<SeriesQuery>,
) -> AppResult<Json<Vec<super::dto::RegistrationsPoint>>> {
    let (range, bucket) = q.validate()?;
    Ok(Json(svc.registrations(&auth, range, bucket).await?))
}

pub async fn debtors_ageing(
    State(svc): State<ReportingService>,
    auth: Require<perm::ReportsView>,
    Query(q): Query<AsOfQuery>,
) -> AppResult<Json<DebtorsAgeing>> {
    let as_of = q.as_of.unwrap_or_else(billing::today);
    Ok(Json(
        svc.debtors_ageing(&auth, as_of, q.practitioner_id).await?,
    ))
}

pub async fn claims_funnel(
    State(svc): State<ReportingService>,
    auth: Require<perm::ReportsView>,
    Query(q): Query<RangeQuery>,
) -> AppResult<Json<super::dto::ClaimsFunnel>> {
    let range = q.validate()?;
    Ok(Json(svc.claims_funnel(&auth, range).await?))
}

pub async fn rejection_reasons(
    State(svc): State<ReportingService>,
    auth: Require<perm::ReportsView>,
    Query(q): Query<RejectionReasonsQuery>,
) -> AppResult<Json<Vec<RejectionReason>>> {
    let params = q.validate()?;
    Ok(Json(
        svc.rejection_reasons(&auth, params.range, params.limit)
            .await?,
    ))
}

pub async fn revenue_by_practitioner(
    State(svc): State<ReportingService>,
    auth: Require<perm::ReportsFinancial>,
    Query(q): Query<RangeQuery>,
) -> AppResult<Json<Vec<RevenueItem>>> {
    let range = q.validate()?;
    Ok(Json(
        svc.revenue_by_practitioner(&auth, range.from, range.to)
            .await?,
    ))
}

pub async fn revenue_by_medical_aid(
    State(svc): State<ReportingService>,
    auth: Require<perm::ReportsView>,
    Query(q): Query<RangeQuery>,
) -> AppResult<Json<Vec<RevenueItem>>> {
    let range = q.validate()?;
    Ok(Json(svc.revenue_by_medical_aid(&auth, range).await?))
}

pub async fn revenue_by_tariff(
    State(svc): State<ReportingService>,
    auth: Require<perm::ReportsView>,
    Query(q): Query<TariffRevenueQuery>,
) -> AppResult<Json<Vec<RevenueItem>>> {
    let params = q.validate()?;
    Ok(Json(svc.revenue_by_tariff(&auth, params).await?))
}

pub async fn revenue_by_icd10_chapter(
    State(svc): State<ReportingService>,
    auth: Require<perm::ReportsView>,
    Query(q): Query<RangeQuery>,
) -> AppResult<Json<Vec<RevenueItem>>> {
    let range = q.validate()?;
    Ok(Json(svc.revenue_by_icd10_chapter(&auth, range).await?))
}
