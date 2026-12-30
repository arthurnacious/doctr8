use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{
        BankLineFilter, BankLineResponse, CashUpQuery, CashUpResponse, CashUpSummary,
        CloseCashUpRequest, ImportResult, ManualBankMatchRequest,
    },
    service::CashupService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn summary(
    State(svc): State<CashupService>,
    auth: Require<perm::BillingView>,
    Query(q): Query<CashUpQuery>,
) -> AppResult<Json<CashUpSummary>> {
    Ok(Json(svc.summary(&auth, q).await?))
}

pub async fn close(
    State(svc): State<CashupService>,
    auth: Require<perm::CashupManage>,
    Json(req): Json<CloseCashUpRequest>,
) -> AppResult<(StatusCode, Json<CashUpResponse>)> {
    Ok((StatusCode::CREATED, Json(svc.close(&auth, req).await?)))
}

pub async fn import_bank_statement(
    State(svc): State<CashupService>,
    auth: Require<perm::CashupManage>,
) -> AppResult<(StatusCode, Json<ImportResult>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.import_bank_statement(&auth).await?),
    ))
}

pub async fn list_bank_lines(
    State(svc): State<CashupService>,
    auth: Require<perm::BillingView>,
    Query(f): Query<BankLineFilter>,
) -> AppResult<Json<Vec<BankLineResponse>>> {
    Ok(Json(svc.list_lines(&auth, f).await?))
}

pub async fn manual_match(
    State(svc): State<CashupService>,
    auth: Require<perm::CashupManage>,
    Path(id): Path<Uuid>,
    Json(req): Json<ManualBankMatchRequest>,
) -> AppResult<Json<BankLineResponse>> {
    Ok(Json(svc.manual_match(&auth, id, req).await?))
}

pub async fn ignore_bank_line(
    State(svc): State<CashupService>,
    auth: Require<perm::CashupManage>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<BankLineResponse>> {
    Ok(Json(svc.ignore_line(&auth, id).await?))
}
