use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{ConditionInput, ConditionResponse, UpdateConditionRequest},
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
    },
    modules::people::persons,
};

#[derive(Clone)]
pub struct ChronicConditionsService {
    pool: PgPool,
}

impl ChronicConditionsService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn list_for_person(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
        include_inactive: bool,
    ) -> AppResult<Vec<ConditionResponse>> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        persons::service::ensure_exists(&mut tx, t, person_id).await?;
        let rows = repo::list_for_person(&mut tx, t, person_id, include_inactive).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "chronic_conditions.viewed",
            "person",
            person_id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn create(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
        input: ConditionInput,
    ) -> AppResult<ConditionResponse> {
        let new = input.validate()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        persons::service::ensure_exists(&mut tx, t, person_id).await?;
        let row = repo::insert(&mut tx, t, person_id, &new, actor.user_id).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "chronic_condition.recorded",
            "patient_chronic_condition",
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
        input: UpdateConditionRequest,
    ) -> AppResult<ConditionResponse> {
        let changes = input.validate()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = repo::update(&mut tx, t, id, &changes)
            .await?
            .ok_or(AppError::NotFound("chronic condition"))?;
        let action = if changes.is_active == Some(false) {
            "chronic_condition.removed"
        } else {
            "chronic_condition.updated"
        };
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            action,
            "patient_chronic_condition",
            row.id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(row)
    }
}
