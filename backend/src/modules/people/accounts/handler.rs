use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};
use uuid::Uuid;

use super::{
    dto::{
        AccountResponse, AddPatientRequest, ChangeMainMemberRequest, MembershipHistoryEntry,
        UpdateAccountRequest,
    },
    service::AccountsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn get(
    State(svc): State<AccountsService>,
    auth: Require<perm::AccountsView>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<AccountResponse>> {
    Ok(Json(svc.get(&auth, id).await?))
}

pub async fn update(
    State(svc): State<AccountsService>,
    auth: Require<perm::AccountsManage>,
    Path(id): Path<Uuid>,
    Json(req): Json<UpdateAccountRequest>,
) -> AppResult<Json<AccountResponse>> {
    Ok(Json(svc.update(&auth, id, req).await?))
}

pub async fn add_patient(
    State(svc): State<AccountsService>,
    auth: Require<perm::PatientsManage>,
    Path(id): Path<Uuid>,
    Json(req): Json<AddPatientRequest>,
) -> AppResult<(StatusCode, Json<AccountResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.add_patient(&auth, id, req).await?),
    ))
}

pub async fn change_main_member(
    State(svc): State<AccountsService>,
    auth: Require<perm::AccountsManage>,
    Path(id): Path<Uuid>,
    Json(req): Json<ChangeMainMemberRequest>,
) -> AppResult<Json<AccountResponse>> {
    Ok(Json(
        svc.change_main_member(&auth, id, req.person_id).await?,
    ))
}

pub async fn membership_history(
    State(svc): State<AccountsService>,
    auth: Require<perm::AccountsView>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Vec<MembershipHistoryEntry>>> {
    Ok(Json(svc.membership_history(&auth, id).await?))
}
