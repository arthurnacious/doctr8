use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{EncounterResponse, RecentEncountersQuery, StartEncounterRequest},
    service::EncountersService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn start(
    State(svc): State<EncountersService>,
    auth: Require<perm::EncountersManage>,
    Path(patient_id): Path<Uuid>,
    Json(req): Json<StartEncounterRequest>,
) -> AppResult<(StatusCode, Json<EncounterResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.start(&auth, patient_id, req).await?),
    ))
}

pub async fn get(
    State(svc): State<EncountersService>,
    auth: Require<perm::PatientsView>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<EncounterResponse>> {
    Ok(Json(svc.get(&auth, id).await?))
}

pub async fn list_for_person(
    State(svc): State<EncountersService>,
    auth: Require<perm::PatientsView>,
    Path(person_id): Path<Uuid>,
) -> AppResult<Json<Vec<EncounterResponse>>> {
    Ok(Json(svc.list_for_person(&auth, person_id).await?))
}

pub async fn list_recent(
    State(svc): State<EncountersService>,
    auth: Require<perm::PatientsView>,
    Query(q): Query<RecentEncountersQuery>,
) -> AppResult<Json<Vec<EncounterResponse>>> {
    Ok(Json(svc.list_recent(&auth, q.limit).await?))
}

pub async fn complete(
    State(svc): State<EncountersService>,
    auth: Require<perm::EncountersManage>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<EncounterResponse>> {
    Ok(Json(svc.complete(&auth, id).await?))
}

pub async fn cancel(
    State(svc): State<EncountersService>,
    auth: Require<perm::EncountersManage>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<EncounterResponse>> {
    Ok(Json(svc.cancel(&auth, id).await?))
}
