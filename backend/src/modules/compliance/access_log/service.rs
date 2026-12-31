use sqlx::PgPool;
use uuid::Uuid;

use super::{dto::AccessLogEntry, repository as repo};
use crate::{
    common::{auth::TenantUser, db, error::AppResult},
    modules::people::persons,
};

#[derive(Clone)]
pub struct AccessLogService {
    pool: PgPool,
}

impl AccessLogService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn list_for_person(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
    ) -> AppResult<Vec<AccessLogEntry>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        persons::service::ensure_exists(&mut tx, actor.tenant_id, person_id).await?;
        let rows = repo::list_for_person(&mut tx, actor.tenant_id, person_id, 200).await?;
        tx.commit().await?;
        Ok(rows)
    }
}
