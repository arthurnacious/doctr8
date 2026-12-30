use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{
    LocationChanges, LocationResponse, NewLocation, NewRoom, RoomChanges, RoomResponse,
};

const LOCATION_COLUMNS: &str = "id, name, is_active, created_at, updated_at";
const ROOM_COLUMNS: &str = "id, location_id, name, is_active, created_at, updated_at";

pub async fn list(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    include_inactive: bool,
) -> Result<Vec<LocationResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {LOCATION_COLUMNS} FROM locations WHERE tenant_id = $1 AND ($2 OR is_active) ORDER BY lower(name)"
    ))
    .bind(tenant_id)
    .bind(include_inactive)
    .fetch_all(conn)
    .await
}

pub async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<LocationResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {LOCATION_COLUMNS} FROM locations WHERE tenant_id = $1 AND id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    new: &NewLocation,
    by: Uuid,
) -> Result<LocationResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO locations (tenant_id, name, created_by) VALUES ($1, $2, $3) RETURNING {LOCATION_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(&new.name)
    .bind(by)
    .fetch_one(conn)
    .await
}

pub async fn update(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    c: &LocationChanges,
) -> Result<Option<LocationResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "UPDATE locations SET name = COALESCE($3, name), is_active = COALESCE($4, is_active)
         WHERE tenant_id = $1 AND id = $2 RETURNING {LOCATION_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(id)
    .bind(&c.name)
    .bind(c.is_active)
    .fetch_optional(conn)
    .await
}

pub async fn list_rooms(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    location_id: Uuid,
    include_inactive: bool,
) -> Result<Vec<RoomResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ROOM_COLUMNS} FROM rooms WHERE tenant_id = $1 AND location_id = $2 AND ($3 OR is_active) ORDER BY lower(name)"
    ))
    .bind(tenant_id)
    .bind(location_id)
    .bind(include_inactive)
    .fetch_all(conn)
    .await
}

pub async fn insert_room(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    location_id: Uuid,
    new: &NewRoom,
    by: Uuid,
) -> Result<RoomResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO rooms (tenant_id, location_id, name, created_by) VALUES ($1, $2, $3, $4) RETURNING {ROOM_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(location_id)
    .bind(&new.name)
    .bind(by)
    .fetch_one(conn)
    .await
}

pub async fn find_room(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<RoomResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ROOM_COLUMNS} FROM rooms WHERE tenant_id = $1 AND id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn update_room(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    c: &RoomChanges,
) -> Result<Option<RoomResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "UPDATE rooms SET name = COALESCE($3, name), is_active = COALESCE($4, is_active)
         WHERE tenant_id = $1 AND id = $2 RETURNING {ROOM_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(id)
    .bind(&c.name)
    .bind(c.is_active)
    .fetch_optional(conn)
    .await
}
