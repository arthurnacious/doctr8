use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{error::AppResult, validation};

#[derive(Deserialize)]
pub struct LocationInput {
    pub name: String,
}

pub struct NewLocation {
    pub name: String,
}

impl LocationInput {
    pub fn validate(self) -> AppResult<NewLocation> {
        Ok(NewLocation {
            name: validation::text("name", &self.name, 100)?,
        })
    }
}

#[derive(Deserialize)]
pub struct UpdateLocationRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub is_active: Option<bool>,
}

pub struct LocationChanges {
    pub name: Option<String>,
    pub is_active: Option<bool>,
}

impl UpdateLocationRequest {
    pub fn validate(self) -> AppResult<LocationChanges> {
        Ok(LocationChanges {
            name: self
                .name
                .map(|n| validation::text("name", &n, 100))
                .transpose()?,
            is_active: self.is_active,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct LocationResponse {
    pub id: Uuid,
    pub name: String,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Deserialize)]
pub struct LocationFilter {
    #[serde(default)]
    pub include_inactive: bool,
}

#[derive(Deserialize)]
pub struct RoomInput {
    pub name: String,
}

pub struct NewRoom {
    pub name: String,
}

impl RoomInput {
    pub fn validate(self) -> AppResult<NewRoom> {
        Ok(NewRoom {
            name: validation::text("name", &self.name, 100)?,
        })
    }
}

#[derive(Deserialize)]
pub struct UpdateRoomRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub is_active: Option<bool>,
}

pub struct RoomChanges {
    pub name: Option<String>,
    pub is_active: Option<bool>,
}

impl UpdateRoomRequest {
    pub fn validate(self) -> AppResult<RoomChanges> {
        Ok(RoomChanges {
            name: self
                .name
                .map(|n| validation::text("name", &n, 100))
                .transpose()?,
            is_active: self.is_active,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct RoomResponse {
    pub id: Uuid,
    pub location_id: Uuid,
    pub name: String,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}
