use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{
        AppointmentFilter, AppointmentInput, AppointmentResponse, FreeSlot, FreeSlotsFilter,
        RescheduleRequest, StatusChangeRequest, WalkInInput,
    },
    service::AppointmentsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn book(
    State(svc): State<AppointmentsService>,
    auth: Require<perm::AppointmentsBook>,
    Json(input): Json<AppointmentInput>,
) -> AppResult<(StatusCode, Json<AppointmentResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.book(&auth, input.validate()?).await?),
    ))
}

pub async fn walk_in(
    State(svc): State<AppointmentsService>,
    auth: Require<perm::AppointmentsBook>,
    Json(input): Json<WalkInInput>,
) -> AppResult<(StatusCode, Json<AppointmentResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.walk_in(&auth, input.validate()?).await?),
    ))
}

pub async fn list(
    State(svc): State<AppointmentsService>,
    auth: Require<perm::DiaryView>,
    Query(f): Query<AppointmentFilter>,
) -> AppResult<Json<Vec<AppointmentResponse>>> {
    Ok(Json(svc.list(&auth, &f).await?))
}

pub async fn free_slots(
    State(svc): State<AppointmentsService>,
    auth: Require<perm::DiaryView>,
    Query(f): Query<FreeSlotsFilter>,
) -> AppResult<Json<Vec<FreeSlot>>> {
    Ok(Json(svc.free_slots(&auth, f).await?))
}

pub async fn get(
    State(svc): State<AppointmentsService>,
    auth: Require<perm::DiaryView>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<AppointmentResponse>> {
    Ok(Json(svc.get(&auth, id).await?))
}

pub async fn reschedule(
    State(svc): State<AppointmentsService>,
    auth: Require<perm::AppointmentsBook>,
    Path(id): Path<Uuid>,
    Json(input): Json<RescheduleRequest>,
) -> AppResult<Json<AppointmentResponse>> {
    Ok(Json(svc.reschedule(&auth, id, input.validate()?).await?))
}

pub async fn set_status(
    State(svc): State<AppointmentsService>,
    auth: Require<perm::AppointmentsBook>,
    Path(id): Path<Uuid>,
    Json(req): Json<StatusChangeRequest>,
) -> AppResult<Json<AppointmentResponse>> {
    Ok(Json(
        svc.set_status(&auth, id, req.status, req.reason).await?,
    ))
}
