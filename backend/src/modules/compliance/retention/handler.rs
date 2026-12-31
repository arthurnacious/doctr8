use axum::{
    Json,
    extract::{Path, State},
};
use uuid::Uuid;

use super::{
    dto::{ResolveRetentionFlag, RetentionFlag, RetentionSettings, UpdateRetentionSettings},
    service::RetentionService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn get_settings(
    State(svc): State<RetentionService>,
    auth: Require<perm::ComplianceManageRetention>,
) -> AppResult<Json<RetentionSettings>> {
    Ok(Json(svc.get_settings(&auth).await?))
}

pub async fn update_settings(
    State(svc): State<RetentionService>,
    auth: Require<perm::ComplianceManageRetention>,
    Json(req): Json<UpdateRetentionSettings>,
) -> AppResult<Json<RetentionSettings>> {
    Ok(Json(svc.update_settings(&auth, req).await?))
}

pub async fn list_flags(
    State(svc): State<RetentionService>,
    auth: Require<perm::ComplianceManageRetention>,
) -> AppResult<Json<Vec<RetentionFlag>>> {
    Ok(Json(svc.list_pending_flags(&auth).await?))
}

pub async fn resolve_flag(
    State(svc): State<RetentionService>,
    auth: Require<perm::ComplianceManageRetention>,
    Path(id): Path<Uuid>,
    Json(req): Json<ResolveRetentionFlag>,
) -> AppResult<Json<RetentionFlag>> {
    Ok(Json(svc.resolve_flag(&auth, id, req).await?))
}
