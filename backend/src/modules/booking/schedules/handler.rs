use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{
        WorkingHourExceptionFilter, WorkingHourExceptionInput, WorkingHourExceptionResponse,
        WorkingHourFilter, WorkingHourInput, WorkingHourResponse,
    },
    service::SchedulesService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list(
    State(svc): State<SchedulesService>,
    auth: Require<perm::DiaryView>,
    Path(provider_id): Path<Uuid>,
    Query(f): Query<WorkingHourFilter>,
) -> AppResult<Json<Vec<WorkingHourResponse>>> {
    Ok(Json(svc.list(&auth, provider_id, f).await?))
}

pub async fn create(
    State(svc): State<SchedulesService>,
    auth: Require<perm::BookingManageSettings>,
    Path(provider_id): Path<Uuid>,
    Json(input): Json<WorkingHourInput>,
) -> AppResult<(StatusCode, Json<WorkingHourResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.create(&auth, provider_id, input).await?),
    ))
}

pub async fn delete(
    State(svc): State<SchedulesService>,
    auth: Require<perm::BookingManageSettings>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    svc.delete(&auth, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn list_exceptions(
    State(svc): State<SchedulesService>,
    auth: Require<perm::DiaryView>,
    Query(f): Query<WorkingHourExceptionFilter>,
) -> AppResult<Json<Vec<WorkingHourExceptionResponse>>> {
    Ok(Json(svc.list_exceptions(&auth, f).await?))
}

pub async fn create_exception(
    State(svc): State<SchedulesService>,
    auth: Require<perm::BookingManageSettings>,
    Path(location_id): Path<Uuid>,
    Json(input): Json<WorkingHourExceptionInput>,
) -> AppResult<(StatusCode, Json<WorkingHourExceptionResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.create_exception(&auth, location_id, input).await?),
    ))
}

pub async fn delete_exception(
    State(svc): State<SchedulesService>,
    auth: Require<perm::BookingManageSettings>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    svc.delete_exception(&auth, id).await?;
    Ok(StatusCode::NO_CONTENT)
}
