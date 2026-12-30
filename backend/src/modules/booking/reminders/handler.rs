use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{ReminderSettingInput, ReminderSettingResponse, UpdateReminderSettingRequest},
    service::ReminderSettingsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list(
    State(svc): State<ReminderSettingsService>,
    auth: Require<perm::BookingManageSettings>,
) -> AppResult<Json<Vec<ReminderSettingResponse>>> {
    Ok(Json(svc.list(&auth).await?))
}

pub async fn create(
    State(svc): State<ReminderSettingsService>,
    auth: Require<perm::BookingManageSettings>,
    Json(input): Json<ReminderSettingInput>,
) -> AppResult<(StatusCode, Json<ReminderSettingResponse>)> {
    Ok((StatusCode::CREATED, Json(svc.create(&auth, input).await?)))
}

pub async fn update(
    State(svc): State<ReminderSettingsService>,
    auth: Require<perm::BookingManageSettings>,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateReminderSettingRequest>,
) -> AppResult<Json<ReminderSettingResponse>> {
    Ok(Json(svc.set_active(&auth, id, input).await?))
}

pub async fn delete(
    State(svc): State<ReminderSettingsService>,
    auth: Require<perm::BookingManageSettings>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    svc.delete(&auth, id).await?;
    Ok(StatusCode::NO_CONTENT)
}
