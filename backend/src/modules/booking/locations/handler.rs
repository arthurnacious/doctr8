use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use serde::Deserialize;
use uuid::Uuid;

use super::{
    dto::{
        LocationFilter, LocationInput, LocationResponse, RoomInput, RoomResponse,
        UpdateLocationRequest, UpdateRoomRequest,
    },
    service::LocationsService,
};
use crate::common::{error::AppResult, guard::Require, permission::perm};

pub async fn list(
    State(svc): State<LocationsService>,
    auth: Require<perm::DiaryView>,
    Query(f): Query<LocationFilter>,
) -> AppResult<Json<Vec<LocationResponse>>> {
    Ok(Json(svc.list(&auth, f).await?))
}

pub async fn create(
    State(svc): State<LocationsService>,
    auth: Require<perm::BookingManageSettings>,
    Json(input): Json<LocationInput>,
) -> AppResult<(StatusCode, Json<LocationResponse>)> {
    Ok((StatusCode::CREATED, Json(svc.create(&auth, input).await?)))
}

pub async fn update(
    State(svc): State<LocationsService>,
    auth: Require<perm::BookingManageSettings>,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateLocationRequest>,
) -> AppResult<Json<LocationResponse>> {
    Ok(Json(svc.update(&auth, id, input).await?))
}

#[derive(Deserialize)]
pub struct RoomFilter {
    #[serde(default)]
    include_inactive: bool,
}

pub async fn list_rooms(
    State(svc): State<LocationsService>,
    auth: Require<perm::DiaryView>,
    Path(location_id): Path<Uuid>,
    Query(f): Query<RoomFilter>,
) -> AppResult<Json<Vec<RoomResponse>>> {
    Ok(Json(
        svc.list_rooms(&auth, location_id, f.include_inactive)
            .await?,
    ))
}

pub async fn create_room(
    State(svc): State<LocationsService>,
    auth: Require<perm::BookingManageSettings>,
    Path(location_id): Path<Uuid>,
    Json(input): Json<RoomInput>,
) -> AppResult<(StatusCode, Json<RoomResponse>)> {
    Ok((
        StatusCode::CREATED,
        Json(svc.create_room(&auth, location_id, input).await?),
    ))
}

pub async fn update_room(
    State(svc): State<LocationsService>,
    auth: Require<perm::BookingManageSettings>,
    Path(id): Path<Uuid>,
    Json(input): Json<UpdateRoomRequest>,
) -> AppResult<Json<RoomResponse>> {
    Ok(Json(svc.update_room(&auth, id, input).await?))
}
