use axum::{
    Json,
    extract::{Query, State},
};

use super::{
    dto::{
        AsOfQuery, BalanceCheckResult, CloseRequest, JournalPage, JournalQuery, LedgerClose,
        OutstandingSummary, RangeQuery,
    },
    service::LedgerService,
};
use crate::{
    common::{error::AppResult, guard::Require, permission::perm},
    modules::billing::today,
};

pub async fn balance_check(
    State(svc): State<LedgerService>,
    auth: Require<perm::ReportsFinancial>,
) -> AppResult<Json<BalanceCheckResult>> {
    Ok(Json(svc.balance_check(&auth).await?))
}

pub async fn kinds_summary(
    State(svc): State<LedgerService>,
    auth: Require<perm::ReportsFinancial>,
    Query(q): Query<RangeQuery>,
) -> AppResult<Json<Vec<super::dto::KindTotal>>> {
    Ok(Json(svc.kinds_summary(&auth, q.validate()?).await?))
}

pub async fn journal(
    State(svc): State<LedgerService>,
    auth: Require<perm::ReportsFinancial>,
    Query(q): Query<JournalQuery>,
) -> AppResult<Json<JournalPage>> {
    let (range, page) = q.validate()?;
    Ok(Json(svc.journal(&auth, range, page).await?))
}

pub async fn collections(
    State(svc): State<LedgerService>,
    auth: Require<perm::ReportsFinancial>,
    Query(q): Query<RangeQuery>,
) -> AppResult<Json<Vec<super::dto::CollectionsRow>>> {
    Ok(Json(svc.collections(&auth, q.validate()?).await?))
}

pub async fn outstanding(
    State(svc): State<LedgerService>,
    auth: Require<perm::ReportsFinancial>,
    Query(q): Query<AsOfQuery>,
) -> AppResult<Json<OutstandingSummary>> {
    Ok(Json(svc.outstanding(&auth, q.as_of).await?))
}

pub async fn adjustments(
    State(svc): State<LedgerService>,
    auth: Require<perm::ReportsFinancial>,
    Query(q): Query<RangeQuery>,
) -> AppResult<Json<Vec<super::dto::AdjustmentRow>>> {
    Ok(Json(svc.adjustments(&auth, q.validate()?).await?))
}

pub async fn list_closes(
    State(svc): State<LedgerService>,
    auth: Require<perm::ReportsFinancial>,
) -> AppResult<Json<Vec<LedgerClose>>> {
    Ok(Json(svc.list_closes(&auth).await?))
}

pub async fn close(
    State(svc): State<LedgerService>,
    auth: Require<perm::LedgerManage>,
    Json(req): Json<CloseRequest>,
) -> AppResult<Json<LedgerClose>> {
    let valid = req.validate(today())?;
    Ok(Json(svc.close(&auth, valid).await?))
}
