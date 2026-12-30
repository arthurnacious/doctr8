use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{AddDiagnosisRequest, DiagnosisResponse},
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult, on_unique},
    },
    modules::{clinical::encounters, coding},
};

const DIAGNOSIS_UNIQUES: &[(&str, &str)] = &[(
    "encounter_diagnoses_tenant_id_encounter_id_icd10_code_key",
    "That diagnosis is already on this visit",
)];

#[derive(Clone)]
pub struct DiagnosesService {
    pool: PgPool,
}

impl DiagnosesService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn list(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
    ) -> AppResult<Vec<DiagnosisResponse>> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        encounters::repository::find(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;
        let rows = repo::list_for_encounter(&mut tx, t, encounter_id).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn add(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
        req: AddDiagnosisRequest,
    ) -> AppResult<DiagnosisResponse> {
        let code = req.normalised_code();
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        encounters::repository::find(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;
        if !coding::repository::unknown_icd10(&mut tx, std::slice::from_ref(&code))
            .await?
            .is_empty()
        {
            return Err(AppError::validation("Unknown or inactive ICD-10 code"));
        }
        let id = repo::insert(&mut tx, t, encounter_id, &code, actor.user_id)
            .await
            .map_err(on_unique(DIAGNOSIS_UNIQUES))?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "diagnosis.added",
            "encounter_diagnosis",
            id,
            json!({"icd10_code": code}),
        )
        .await?;
        let out = find(&mut tx, t, id).await?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn remove(&self, actor: &TenantUser, id: Uuid) -> AppResult<()> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if repo::delete(&mut tx, t, id).await? == 0 {
            return Err(AppError::NotFound("diagnosis"));
        }
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "diagnosis.removed",
            "encounter_diagnosis",
            id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(())
    }

    pub async fn set_primary(&self, actor: &TenantUser, id: Uuid) -> AppResult<DiagnosisResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let d = find(&mut tx, t, id).await?;
        repo::set_primary(&mut tx, t, d.encounter_id, id).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "diagnosis.set_primary",
            "encounter_diagnosis",
            id,
            json!({}),
        )
        .await?;
        let out = find(&mut tx, t, id).await?;
        tx.commit().await?;
        Ok(out)
    }
}

async fn find(
    conn: &mut sqlx::PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> AppResult<DiagnosisResponse> {
    repo::find(conn, tenant_id, id)
        .await?
        .ok_or(AppError::NotFound("diagnosis"))
}
