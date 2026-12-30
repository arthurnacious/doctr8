use axum::{
    Json,
    extract::{Path, Query, State},
};
use uuid::Uuid;

use super::{
    dto::{
        ClaimDetail, ClaimListItem, ClaimResponse, ClaimsFilter, ReverseClaimRequest,
        ValidationResult,
    },
    service::ClaimsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn get(
    State(svc): State<ClaimsService>,
    auth: Require<perm::BillingView>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<ClaimDetail>> {
    Ok(Json(svc.get(&auth, id).await?))
}

pub async fn list(
    State(svc): State<ClaimsService>,
    auth: Require<perm::BillingView>,
    Query(f): Query<ClaimsFilter>,
) -> AppResult<Json<Vec<ClaimListItem>>> {
    Ok(Json(svc.list(&auth, f).await?))
}

pub async fn validate(
    State(svc): State<ClaimsService>,
    auth: Require<perm::BillingManage>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<ValidationResult>> {
    Ok(Json(svc.validate(&auth, id).await?))
}

pub async fn submit(
    State(svc): State<ClaimsService>,
    auth: Require<perm::BillingManage>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<ClaimResponse>> {
    Ok(Json(svc.submit(&auth, id).await?))
}

pub async fn resubmit(
    State(svc): State<ClaimsService>,
    auth: Require<perm::BillingManage>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<ClaimResponse>> {
    Ok(Json(svc.resubmit(&auth, id).await?))
}

pub async fn reverse(
    State(svc): State<ClaimsService>,
    auth: Require<perm::BillingManage>,
    Path(id): Path<Uuid>,
    Json(req): Json<ReverseClaimRequest>,
) -> AppResult<Json<ClaimResponse>> {
    Ok(Json(svc.reverse(&auth, id, req).await?))
}
