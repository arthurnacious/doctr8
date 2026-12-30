use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{WaitingListEntryInput, WaitingListEntryResponse, WaitingListFilter},
    service::WaitingListService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list(
    State(svc): State<WaitingListService>,
    auth: Require<perm::DiaryView>,
) -> AppResult<Json<Vec<WaitingListEntryResponse>>> {
    Ok(Json(svc.list(&auth).await?))
}

pub async fn matches(
    State(svc): State<WaitingListService>,
    auth: Require<perm::DiaryView>,
    Query(f): Query<WaitingListFilter>,
) -> AppResult<Json<Vec<WaitingListEntryResponse>>> {
    Ok(Json(svc.matches(&auth, f).await?))
}

pub async fn add(
    State(svc): State<WaitingListService>,
    auth: Require<perm::AppointmentsBook>,
    Json(input): Json<WaitingListEntryInput>,
) -> AppResult<(StatusCode, Json<WaitingListEntryResponse>)> {
    Ok((StatusCode::CREATED, Json(svc.add(&auth, input).await?)))
}

pub async fn remove(
    State(svc): State<WaitingListService>,
    auth: Require<perm::AppointmentsBook>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    svc.remove(&auth, id).await?;
    Ok(StatusCode::NO_CONTENT)
}
