use axum::{
    Json,
    extract::{Path, State},
};
use uuid::Uuid;

use super::{
    dto::{SaveVitalsRequest, VitalsResponse, VitalsTrendPoint},
    service::VitalsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn get(
    State(svc): State<VitalsService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(encounter_id): Path<Uuid>,
) -> AppResult<Json<Option<VitalsResponse>>> {
    Ok(Json(svc.get(&auth, encounter_id).await?))
}

pub async fn save(
    State(svc): State<VitalsService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(encounter_id): Path<Uuid>,
    Json(req): Json<SaveVitalsRequest>,
) -> AppResult<Json<VitalsResponse>> {
    Ok(Json(svc.save(&auth, encounter_id, req).await?))
}

pub async fn trend_for_person(
    State(svc): State<VitalsService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(person_id): Path<Uuid>,
) -> AppResult<Json<Vec<VitalsTrendPoint>>> {
    Ok(Json(svc.trend_for_person(&auth, person_id).await?))
}
