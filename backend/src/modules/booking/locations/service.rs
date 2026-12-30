use serde_json::json;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use super::{
    dto::{
        LocationChanges, LocationFilter, LocationInput, LocationResponse, RoomChanges, RoomInput,
        RoomResponse, UpdateLocationRequest, UpdateRoomRequest,
    },
    repository as repo,
};
use crate::common::{
    audit,
    auth::TenantUser,
    db,
    error::{AppError, AppResult, on_unique},
};

const LOCATION_UNIQUES: &[(&str, &str)] = &[(
    "locations_name_uq",
    "A location with this name already exists",
)];
const ROOM_UNIQUES: &[(&str, &str)] = &[(
    "rooms_name_uq",
    "A room with this name already exists at this location",
)];

#[derive(Clone)]
pub struct LocationsService {
    pool: PgPool,
}

impl LocationsService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn list(
        &self,
        actor: &TenantUser,
        f: LocationFilter,
    ) -> AppResult<Vec<LocationResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list(&mut tx, actor.tenant_id, f.include_inactive).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn create(
        &self,
        actor: &TenantUser,
        input: LocationInput,
    ) -> AppResult<LocationResponse> {
        let new = input.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::insert(&mut tx, actor.tenant_id, &new, actor.user_id)
            .await
            .map_err(on_unique(LOCATION_UNIQUES))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "location.created",
            "location",
            row.id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn update(
        &self,
        actor: &TenantUser,
        id: Uuid,
        input: UpdateLocationRequest,
    ) -> AppResult<LocationResponse> {
        let changes: LocationChanges = input.validate()?;
        let fields = location_changed_fields(&changes);
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::update(&mut tx, actor.tenant_id, id, &changes)
            .await
            .map_err(on_unique(LOCATION_UNIQUES))?
            .ok_or(AppError::NotFound("location"))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "location.updated",
            "location",
            row.id,
            json!({"fields": fields}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn list_rooms(
        &self,
        actor: &TenantUser,
        location_id: Uuid,
        include_inactive: bool,
    ) -> AppResult<Vec<RoomResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        usable(&mut tx, actor.tenant_id, location_id).await?;
        let rows =
            repo::list_rooms(&mut tx, actor.tenant_id, location_id, include_inactive).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn create_room(
        &self,
        actor: &TenantUser,
        location_id: Uuid,
        input: RoomInput,
    ) -> AppResult<RoomResponse> {
        let new = input.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        usable(&mut tx, actor.tenant_id, location_id).await?;
        let row = repo::insert_room(&mut tx, actor.tenant_id, location_id, &new, actor.user_id)
            .await
            .map_err(on_unique(ROOM_UNIQUES))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "room.created",
            "room",
            row.id,
            json!({"location_id": location_id}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn update_room(
        &self,
        actor: &TenantUser,
        id: Uuid,
        input: UpdateRoomRequest,
    ) -> AppResult<RoomResponse> {
        let changes: RoomChanges = input.validate()?;
        let fields = room_changed_fields(&changes);
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::update_room(&mut tx, actor.tenant_id, id, &changes)
            .await
            .map_err(on_unique(ROOM_UNIQUES))?
            .ok_or(AppError::NotFound("room"))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "room.updated",
            "room",
            row.id,
            json!({"fields": fields}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }
}

fn location_changed_fields(c: &LocationChanges) -> Vec<&'static str> {
    let mut fields = Vec::new();
    if c.name.is_some() {
        fields.push("name");
    }
    if c.is_active.is_some() {
        fields.push("is_active");
    }
    fields
}

fn room_changed_fields(c: &RoomChanges) -> Vec<&'static str> {
    let mut fields = Vec::new();
    if c.name.is_some() {
        fields.push("name");
    }
    if c.is_active.is_some() {
        fields.push("is_active");
    }
    fields
}

/// An active location, for creating rooms, working hours and appointments
/// against it.
pub async fn usable(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> AppResult<LocationResponse> {
    let l = repo::find(conn, tenant_id, id)
        .await?
        .ok_or(AppError::NotFound("location"))?;
    if !l.is_active {
        return Err(AppError::validation("That location is inactive"));
    }
    Ok(l)
}

/// An active room, for booking an appointment into it. Must belong to
/// `location_id` when one is given.
pub async fn usable_room(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    location_id: Option<Uuid>,
) -> AppResult<RoomResponse> {
    let r = repo::find_room(conn, tenant_id, id)
        .await?
        .ok_or(AppError::NotFound("room"))?;
    if !r.is_active {
        return Err(AppError::validation("That room is inactive"));
    }
    if let Some(loc) = location_id
        && r.location_id != loc
    {
        return Err(AppError::validation(
            "That room is not at the chosen location",
        ));
    }
    Ok(r)
}
