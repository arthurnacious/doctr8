use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{
        AddAddendumRequest, AddendumResponse, NoteResponse, SaveNoteRequest, TemplateFilter,
        TemplateInput, TemplateResponse, UpdateTemplateRequest,
    },
    service::NotesService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn get(
    State(svc): State<NotesService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(encounter_id): Path<Uuid>,
) -> AppResult<Json<Option<NoteResponse>>> {
    Ok(Json(svc.get(&auth, encounter_id).await?))
}

pub async fn save(
    State(svc): State<NotesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(encounter_id): Path<Uuid>,
    Json(req): Json<SaveNoteRequest>,
) -> AppResult<Json<NoteResponse>> {
    Ok(Json(svc.save(&auth, encounter_id, req).await?))
}

pub async fn sign(
    State(svc): State<NotesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(encounter_id): Path<Uuid>,
) -> AppResult<Json<NoteResponse>> {
    Ok(Json(svc.sign(&auth, encounter_id).await?))
}

pub async fn list_addenda(
    State(svc): State<NotesService>,
    auth: Require<perm::ClinicalNotesView>,
    Path(encounter_id): Path<Uuid>,
) -> AppResult<Json<Vec<AddendumResponse>>> {
    Ok(Json(svc.list_addenda(&auth, encounter_id).await?))
}

pub async fn add_addendum(
    State(svc): State<NotesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(encounter_id): Path<Uuid>,
    Json(req): Json<AddAddendumRequest>,
) -> AppResult<(StatusCode, Json<AddendumResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.add_addendum(&auth, encounter_id, req.body).await?),
    ))
}

pub async fn list_templates(
    State(svc): State<NotesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Query(f): Query<TemplateFilter>,
) -> AppResult<Json<Vec<TemplateResponse>>> {
    Ok(Json(svc.list_templates(&auth, f.include_inactive).await?))
}

pub async fn create_template(
    State(svc): State<NotesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Json(input): Json<TemplateInput>,
) -> AppResult<(StatusCode, Json<TemplateResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.create_template(&auth, input).await?),
    ))
}

pub async fn update_template(
    State(svc): State<NotesService>,
    auth: Require<perm::ClinicalNotesWrite>,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateTemplateRequest>,
) -> AppResult<Json<TemplateResponse>> {
    Ok(Json(svc.update_template(&auth, id, input).await?))
}
