use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{
        CreateLetterRequest, LetterResponse, TemplateFilter, TemplateInput, TemplateResponse,
        UpdateTemplateRequest,
    },
    service::LettersService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list_templates(
    State(svc): State<LettersService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Query(f): Query<TemplateFilter>,
) -> AppResult<Json<Vec<TemplateResponse>>> {
    let kind = f.kind.map(|k| k.as_str());
    Ok(Json(
        svc.list_templates(&auth, kind, f.include_inactive).await?,
    ))
}

pub async fn create_template(
    State(svc): State<LettersService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Json(input): Json<TemplateInput>,
) -> AppResult<(StatusCode, Json<TemplateResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.create_template(&auth, input).await?),
    ))
}

pub async fn update_template(
    State(svc): State<LettersService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateTemplateRequest>,
) -> AppResult<Json<TemplateResponse>> {
    Ok(Json(svc.update_template(&auth, id, input).await?))
}

pub async fn create(
    State(svc): State<LettersService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(encounter_id): Path<Uuid>,
    Json(req): Json<CreateLetterRequest>,
) -> AppResult<(StatusCode, Json<LetterResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.create(&auth, encounter_id, req).await?),
    ))
}

pub async fn list_for_encounter(
    State(svc): State<LettersService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(encounter_id): Path<Uuid>,
) -> AppResult<Json<Vec<LetterResponse>>> {
    Ok(Json(svc.list_for_encounter(&auth, encounter_id).await?))
}

pub async fn list_for_person(
    State(svc): State<LettersService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(person_id): Path<Uuid>,
) -> AppResult<Json<Vec<LetterResponse>>> {
    Ok(Json(svc.list_for_person(&auth, person_id).await?))
}

pub async fn get(
    State(svc): State<LettersService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<LetterResponse>> {
    Ok(Json(svc.get(&auth, id).await?))
}
