use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{AddDiagnosisRequest, DiagnosisResponse},
    service::DiagnosesService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list(
    State(svc): State<DiagnosesService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(encounter_id): Path<Uuid>,
) -> AppResult<Json<Vec<DiagnosisResponse>>> {
    Ok(Json(svc.list(&auth, encounter_id).await?))
}

pub async fn add(
    State(svc): State<DiagnosesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(encounter_id): Path<Uuid>,
    Json(req): Json<AddDiagnosisRequest>,
) -> AppResult<(StatusCode, Json<DiagnosisResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.add(&auth, encounter_id, req).await?),
    ))
}

pub async fn remove(
    State(svc): State<DiagnosesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    svc.remove(&auth, id).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn set_primary(
    State(svc): State<DiagnosesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<DiagnosisResponse>> {
    Ok(Json(svc.set_primary(&auth, id).await?))
}
