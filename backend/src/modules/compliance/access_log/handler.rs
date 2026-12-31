use axum::{
    Json,
    extract::{Path, State},
};
use uuid::Uuid;

use super::{dto::AccessLogEntry, service::AccessLogService};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list(
    State(svc): State<AccessLogService>,
    auth: Require<perm::ComplianceViewAccessLog>,
    Path(person_id): Path<Uuid>,
) -> AppResult<Json<Vec<AccessLogEntry>>> {
    Ok(Json(svc.list_for_person(&auth, person_id).await?))
}
