use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{
        AppointmentTypeChanges, AppointmentTypeFilter, AppointmentTypeInput,
        AppointmentTypeResponse, UpdateAppointmentTypeRequest,
    },
    repository as repo,
};
use crate::common::{
    audit,
    auth::TenantUser,
    db,
    error::{AppError, AppResult, on_unique},
};

const UNIQUES: &[(&str, &str)] = &[(
    "appointment_types_name_uq",
    "An appointment type with this name already exists",
)];

#[derive(Clone)]
pub struct AppointmentTypesService {
    pool: PgPool,
}

impl AppointmentTypesService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn list(
        &self,
        actor: &TenantUser,
        f: AppointmentTypeFilter,
    ) -> AppResult<Vec<AppointmentTypeResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list(&mut tx, actor.tenant_id, f.include_inactive).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn create(
        &self,
        actor: &TenantUser,
        input: AppointmentTypeInput,
    ) -> AppResult<AppointmentTypeResponse> {
        let new = input.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        check_tariffs(&mut tx, &new.tariff_code_ids).await?;
        let row = repo::insert(&mut tx, actor.tenant_id, &new, actor.user_id)
            .await
            .map_err(on_unique(UNIQUES))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "appointment_type.created",
            "appointment_type",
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
        input: UpdateAppointmentTypeRequest,
    ) -> AppResult<AppointmentTypeResponse> {
        let changes = input.validate()?;
        let fields = changed_fields(&changes);
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if let Some(ids) = &changes.tariff_code_ids {
            check_tariffs(&mut tx, ids).await?;
        }
        let row = repo::update(&mut tx, actor.tenant_id, id, &changes)
            .await
            .map_err(on_unique(UNIQUES))?
            .ok_or(AppError::NotFound("appointment type"))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "appointment_type.updated",
            "appointment_type",
            row.id,
            json!({"fields": fields}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }
}

fn changed_fields(c: &AppointmentTypeChanges) -> Vec<&'static str> {
    let mut fields = Vec::new();
    if c.name.is_some() {
        fields.push("name");
    }
    if c.default_duration_mins.is_some() {
        fields.push("default_duration_mins");
    }
    if c.color.is_some() {
        fields.push("color");
    }
    if c.is_active.is_some() {
        fields.push("is_active");
    }
    if c.tariff_code_ids.is_some() {
        fields.push("tariff_code_ids");
    }
    fields
}

async fn check_tariffs(conn: &mut sqlx::PgConnection, ids: &[Uuid]) -> AppResult<()> {
    if ids.is_empty() {
        return Ok(());
    }
    let found: i64 = sqlx::query_scalar("SELECT count(*) FROM tariff_codes WHERE id = ANY($1)")
        .bind(ids)
        .fetch_one(conn)
        .await?;
    if found as usize != ids.len() {
        return Err(AppError::validation("One or more tariff codes don't exist"));
    }
    Ok(())
}
