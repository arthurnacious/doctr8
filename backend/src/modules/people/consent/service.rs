use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{ConsentResponse, RecordConsentRequest},
    repository as repo,
};
use crate::{
    common::{audit, auth::TenantUser, db, error::AppResult, ws::EventBus},
    modules::people::{accounts, persons},
};

#[derive(Clone)]
pub struct ConsentService {
    pool: PgPool,
    bus: EventBus,
}

impl ConsentService {
    pub fn new(pool: PgPool, bus: EventBus) -> Self {
        Self { pool, bus }
    }

    pub async fn record(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
        req: RecordConsentRequest,
    ) -> AppResult<ConsentResponse> {
        let new = req.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        persons::service::ensure_exists(&mut tx, actor.tenant_id, person_id).await?;

        let rec = repo::insert(&mut tx, actor.tenant_id, person_id, &new, actor.user_id).await?;
        // consent_type/status are enum values, never anything a person
        // typed; `note` is the one free-text field here, so it's excluded.
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "consent.recorded",
            "person",
            person_id,
            serde_json::json!({ "consent_type": rec.consent_type, "status": rec.status }),
        )
        .await?;
        let files =
            accounts::repository::involving_person(&mut tx, actor.tenant_id, person_id).await?;
        accounts::service::announce_files(&mut tx, &self.bus, actor.tenant_id, files).await?;
        tx.commit().await?;
        Ok(rec)
    }

    pub async fn list(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
    ) -> AppResult<Vec<ConsentResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        persons::service::ensure_exists(&mut tx, actor.tenant_id, person_id).await?;
        let records = repo::list(&mut tx, actor.tenant_id, person_id).await?;
        tx.commit().await?;
        Ok(records)
    }
}
