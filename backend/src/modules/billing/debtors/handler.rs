use axum::{
    Json,
    extract::{Path, Query, State},
};
use uuid::Uuid;

use super::{
    dto::{
        BulkFollowUpRequest, BulkStatementRequest, BulkStatementResult, BulkWriteOffRequest,
        BulkWriteOffResult, DebtorsFilter, DebtorsPage, FollowUpRequest, FollowUpResponse,
    },
    service::DebtorsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list(
    State(svc): State<DebtorsService>,
    auth: Require<perm::BillingView>,
    Query(f): Query<DebtorsFilter>,
) -> AppResult<Json<DebtorsPage>> {
    Ok(Json(svc.list(&auth, f).await?))
}

pub async fn write_off(
    State(svc): State<DebtorsService>,
    auth: Require<perm::JournalsManage>,
    Json(req): Json<BulkWriteOffRequest>,
) -> AppResult<Json<BulkWriteOffResult>> {
    Ok(Json(svc.bulk_write_off(&auth, req).await?))
}

pub async fn send_statements(
    State(svc): State<DebtorsService>,
    auth: Require<perm::DebtorsManage>,
    Json(req): Json<BulkStatementRequest>,
) -> AppResult<Json<BulkStatementResult>> {
    Ok(Json(svc.bulk_send_statements(&auth, req).await?))
}

pub async fn create_followup(
    State(svc): State<DebtorsService>,
    auth: Require<perm::DebtorsManage>,
    Path(account_id): Path<Uuid>,
    Json(req): Json<FollowUpRequest>,
) -> AppResult<Json<FollowUpResponse>> {
    Ok(Json(svc.create_followup(&auth, account_id, req).await?))
}

pub async fn bulk_create_followups(
    State(svc): State<DebtorsService>,
    auth: Require<perm::DebtorsManage>,
    Json(req): Json<BulkFollowUpRequest>,
) -> AppResult<Json<Vec<FollowUpResponse>>> {
    Ok(Json(svc.bulk_create_followups(&auth, req).await?))
}

pub async fn list_followups_for_account(
    State(svc): State<DebtorsService>,
    auth: Require<perm::BillingView>,
    Path(account_id): Path<Uuid>,
) -> AppResult<Json<Vec<FollowUpResponse>>> {
    Ok(Json(
        svc.list_followups_for_account(&auth, account_id).await?,
    ))
}

pub async fn my_followups_today(
    State(svc): State<DebtorsService>,
    auth: Require<perm::DebtorsManage>,
) -> AppResult<Json<Vec<FollowUpResponse>>> {
    Ok(Json(svc.my_followups_today(&auth).await?))
}

pub async fn mark_followup_done(
    State(svc): State<DebtorsService>,
    auth: Require<perm::DebtorsManage>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<FollowUpResponse>> {
    Ok(Json(svc.mark_followup_done(&auth, id).await?))
}
