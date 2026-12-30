use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{
        AppointmentTypeFilter, AppointmentTypeInput, AppointmentTypeResponse,
        UpdateAppointmentTypeRequest,
    },
    service::AppointmentTypesService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list(
    State(svc): State<AppointmentTypesService>,
    auth: Require<perm::DiaryView>,
    Query(f): Query<AppointmentTypeFilter>,
) -> AppResult<Json<Vec<AppointmentTypeResponse>>> {
    Ok(Json(svc.list(&auth, f).await?))
}

pub async fn create(
    State(svc): State<AppointmentTypesService>,
    auth: Require<perm::BookingManageSettings>,
    Json(input): Json<AppointmentTypeInput>,
) -> AppResult<(StatusCode, Json<AppointmentTypeResponse>)> {
    Ok((StatusCode::CREATED, Json(svc.create(&auth, input).await?)))
}

pub async fn update(
    State(svc): State<AppointmentTypesService>,
    auth: Require<perm::BookingManageSettings>,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateAppointmentTypeRequest>,
) -> AppResult<Json<AppointmentTypeResponse>> {
    Ok(Json(svc.update(&auth, id, input).await?))
}
