use axum::{
    Json,
    extract::{Multipart, Path, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{DocumentResponse, DocumentUpload, DownloadLink},
    service::DocumentsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn upload(
    State(svc): State<DocumentsService>,
    auth: Require<perm::DocumentsManage>,
    Path(person_id): Path<Uuid>,
    mut multipart: Multipart,
) -> AppResult<(StatusCode, Json<DocumentResponse>)> {
    let mut doc_type = String::new();
    let mut note: Option<String> = None;
    let mut filename: Option<String> = None;
    let mut bytes: Vec<u8> = Vec::new();
    let mut encounter_id: Option<Uuid> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|_| crate::common::error::AppError::validation("Invalid upload"))?
    {
        match field.name().unwrap_or("") {
            "doc_type" => doc_type = field.text().await.unwrap_or_default(),
            "note" => note = field.text().await.ok(),
            "encounter_id" => encounter_id = field.text().await.ok().and_then(|s| s.parse().ok()),
            "file" => {
                filename = field.file_name().map(str::to_owned);
                bytes = field.bytes().await.unwrap_or_default().to_vec();
            }
            _ => {}
        }
    }

    let upload = DocumentUpload {
        doc_type,
        note,
        filename,
        bytes,
        encounter_id,
    };
    Ok((
        StatusCode::CREATED,
        Json(svc.upload(&auth, person_id, upload).await?),
    ))
}

pub async fn list(
    State(svc): State<DocumentsService>,
    auth: Require<perm::DocumentsView>,
    Path(person_id): Path<Uuid>,
) -> AppResult<Json<Vec<DocumentResponse>>> {
    Ok(Json(svc.list(&auth, person_id).await?))
}

pub async fn list_for_encounter(
    State(svc): State<DocumentsService>,
    auth: Require<perm::DocumentsView>,
    Path(encounter_id): Path<Uuid>,
) -> AppResult<Json<Vec<DocumentResponse>>> {
    Ok(Json(svc.list_for_encounter(&auth, encounter_id).await?))
}

pub async fn download(
    State(svc): State<DocumentsService>,
    auth: Require<perm::DocumentsView>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<DownloadLink>> {
    Ok(Json(svc.download_link(&auth, id).await?))
}

pub async fn delete(
    State(svc): State<DocumentsService>,
    auth: Require<perm::DocumentsManage>,
    Path(id): Path<Uuid>,
) -> AppResult<StatusCode> {
    svc.delete(&auth, id).await?;
    Ok(StatusCode::NO_CONTENT)
}
