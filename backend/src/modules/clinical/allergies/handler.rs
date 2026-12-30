use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{AllergyFilter, AllergyInput, AllergyResponse, UpdateAllergyRequest},
    service::AllergiesService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list_for_person(
    State(svc): State<AllergiesService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(person_id): Path<Uuid>,
    Query(f): Query<AllergyFilter>,
) -> AppResult<Json<Vec<AllergyResponse>>> {
    Ok(Json(
        svc.list_for_person(&auth, person_id, f.include_inactive)
            .await?,
    ))
}

pub async fn create(
    State(svc): State<AllergiesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(person_id): Path<Uuid>,
    Json(input): Json<AllergyInput>,
) -> AppResult<(StatusCode, Json<AllergyResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.create(&auth, person_id, input).await?),
    ))
}

pub async fn update(
    State(svc): State<AllergiesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateAllergyRequest>,
) -> AppResult<Json<AllergyResponse>> {
    Ok(Json(svc.update(&auth, id, input).await?))
}
