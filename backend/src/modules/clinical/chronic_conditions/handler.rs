use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{ConditionFilter, ConditionInput, ConditionResponse, UpdateConditionRequest},
    service::ChronicConditionsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list_for_person(
    State(svc): State<ChronicConditionsService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(person_id): Path<Uuid>,
    Query(f): Query<ConditionFilter>,
) -> AppResult<Json<Vec<ConditionResponse>>> {
    Ok(Json(
        svc.list_for_person(&auth, person_id, f.include_inactive)
            .await?,
    ))
}

pub async fn create(
    State(svc): State<ChronicConditionsService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(person_id): Path<Uuid>,
    Json(input): Json<ConditionInput>,
) -> AppResult<(StatusCode, Json<ConditionResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.create(&auth, person_id, input).await?),
    ))
}

pub async fn update(
    State(svc): State<ChronicConditionsService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateConditionRequest>,
) -> AppResult<Json<ConditionResponse>> {
    Ok(Json(svc.update(&auth, id, input).await?))
}
