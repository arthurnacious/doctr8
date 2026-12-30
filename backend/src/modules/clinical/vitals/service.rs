use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{SaveVitalsRequest, VitalsResponse, VitalsTrendPoint, to_response},
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
    },
    modules::clinical::encounters,
};

#[derive(Clone)]
pub struct VitalsService {
    pool: PgPool,
}

impl VitalsService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn get(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
    ) -> AppResult<Option<VitalsResponse>> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        // "No vitals yet" is a real answer only for an encounter that's
        // actually yours; otherwise this would leak that the id exists at all.
        encounters::repository::find(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;
        let row = repo::find_by_encounter(&mut tx, t, encounter_id).await?;
        if let Some(r) = &row {
            audit::record(
                &mut tx,
                t,
                actor.user_id,
                "vitals.viewed",
                "vital_signs",
                r.id,
                json!({}),
            )
            .await?;
        }
        tx.commit().await?;
        Ok(row.map(to_response))
    }

    /// Create-or-update this encounter's single vitals reading.
    pub async fn save(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
        req: SaveVitalsRequest,
    ) -> AppResult<VitalsResponse> {
        let req = req.validate()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let existing = repo::find_by_encounter(&mut tx, t, encounter_id).await?;
        if existing.is_none() {
            encounters::repository::find(&mut tx, t, encounter_id)
                .await?
                .ok_or(AppError::NotFound("encounter"))?;
        }
        let id = if let Some(e) = &existing {
            repo::update(&mut tx, t, e.id, &req).await?;
            audit::record(
                &mut tx,
                t,
                actor.user_id,
                "vitals.updated",
                "vital_signs",
                e.id,
                json!({}),
            )
            .await?;
            e.id
        } else {
            let id = repo::insert(&mut tx, t, encounter_id, &req, actor.user_id).await?;
            audit::record(
                &mut tx,
                t,
                actor.user_id,
                "vitals.recorded",
                "vital_signs",
                id,
                json!({}),
            )
            .await?;
            id
        };
        let row = repo::find(&mut tx, t, id)
            .await?
            .ok_or_else(|| AppError::Internal(anyhow::anyhow!("vitals row vanished")))?;
        tx.commit().await?;
        Ok(to_response(row))
    }

    pub async fn trend_for_person(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
    ) -> AppResult<Vec<VitalsTrendPoint>> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::trend_for_person(&mut tx, t, person_id).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "vitals.trend_viewed",
            "person",
            person_id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(rows)
    }
}
