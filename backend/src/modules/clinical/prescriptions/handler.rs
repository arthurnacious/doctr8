use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{AddItemRequest, PrescriptionResponse},
    service::PrescriptionsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn get(
    State(svc): State<PrescriptionsService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(encounter_id): Path<Uuid>,
) -> AppResult<Json<Option<PrescriptionResponse>>> {
    Ok(Json(svc.get(&auth, encounter_id).await?))
}

pub async fn add_item(
    State(svc): State<PrescriptionsService>,
    auth: Require<perm::PrescriptionsPrescribe>,
    Path(encounter_id): Path<Uuid>,
    Json(req): Json<AddItemRequest>,
) -> AppResult<(StatusCode, Json<PrescriptionResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.add_item(&auth, encounter_id, req).await?),
    ))
}

pub async fn remove_item(
    State(svc): State<PrescriptionsService>,
    auth: Require<perm::PrescriptionsPrescribe>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    svc.remove_item(&auth, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn repeat_chronic(
    State(svc): State<PrescriptionsService>,
    auth: Require<perm::PrescriptionsPrescribe>,
    Path(encounter_id): Path<Uuid>,
) -> AppResult<Json<PrescriptionResponse>> {
    Ok(Json(svc.repeat_chronic(&auth, encounter_id).await?))
}
