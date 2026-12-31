use axum::{
    Json,
    extract::{Path, State},
    http::{StatusCode, header},
};
use uuid::Uuid;

use super::{
    dto::{DataRequestResponse, NewDataRequest, ResolveDataRequest},
    service::DataRequestsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn create(
    State(svc): State<DataRequestsService>,
    auth: Require<perm::ComplianceManageDataRequests>,
    Path(person_id): Path<Uuid>,
    Json(req): Json<NewDataRequest>,
) -> AppResult<(StatusCode, Json<DataRequestResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.create(&auth, person_id, req).await?),
    ))
}

pub async fn list(
    State(svc): State<DataRequestsService>,
    auth: Require<perm::ComplianceManageDataRequests>,
    Path(person_id): Path<Uuid>,
) -> AppResult<Json<Vec<DataRequestResponse>>> {
    Ok(Json(svc.list_for_person(&auth, person_id).await?))
}

pub async fn resolve(
    State(svc): State<DataRequestsService>,
    auth: Require<perm::ComplianceManageDataRequests>,
    Path(id): Path<Uuid>,
    Json(req): Json<ResolveDataRequest>,
) -> AppResult<Json<DataRequestResponse>> {
    Ok(Json(svc.resolve(&auth, id, req).await?))
}

pub async fn export(
    State(svc): State<DataRequestsService>,
    auth: Require<perm::ComplianceManageDataRequests>,
    Path(person_id): Path<Uuid>,
) -> AppResult<([(header::HeaderName, String); 2], Vec<u8>)> {
    let zip = svc.export(&auth, person_id).await?;
    Ok((
        [
            (header::CONTENT_TYPE, "application/zip".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"patient-data-export-{person_id}.zip\""),
            ),
        ],
        zip,
    ))
}
