use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{EraLineFilter, EraLineResponse, ImportResult, ManualMatchRequest},
    service::EraService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn import(
    State(svc): State<EraService>,
    auth: Require<perm::PaymentsManage>,
    Path(scheme_id): Path<Uuid>,
) -> AppResult<(StatusCode, Json<ImportResult>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.import(&auth, scheme_id).await?),
    ))
}

pub async fn list(
    State(svc): State<EraService>,
    auth: Require<perm::BillingView>,
    Query(f): Query<EraLineFilter>,
) -> AppResult<Json<Vec<EraLineResponse>>> {
    Ok(Json(svc.list_lines(&auth, f).await?))
}

pub async fn manual_match(
    State(svc): State<EraService>,
    auth: Require<perm::PaymentsManage>,
    Path(id): Path<Uuid>,
    Json(req): Json<ManualMatchRequest>,
) -> AppResult<Json<EraLineResponse>> {
    Ok(Json(svc.manual_match(&auth, id, req).await?))
}

pub async fn ignore(
    State(svc): State<EraService>,
    auth: Require<perm::PaymentsManage>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<EraLineResponse>> {
    Ok(Json(svc.ignore_line(&auth, id).await?))
}
