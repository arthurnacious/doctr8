use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{ConsentResponse, RecordConsentRequest},
    service::ConsentService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn record(
    State(svc): State<ConsentService>,
    auth: Require<perm::ConsentManage>,
    Path(person_id): Path<Uuid>,
    Json(req): Json<RecordConsentRequest>,
) -> AppResult<(StatusCode, Json<ConsentResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.record(&auth, person_id, req).await?),
    ))
}

pub async fn list(
    State(svc): State<ConsentService>,
    auth: Require<perm::ConsentView>,
    Path(person_id): Path<Uuid>,
) -> AppResult<Json<Vec<ConsentResponse>>> {
    Ok(Json(svc.list(&auth, person_id).await?))
}
