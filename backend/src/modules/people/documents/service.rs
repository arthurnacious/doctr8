use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{DocumentResponse, DocumentUpload, DownloadLink},
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
        storage::ObjectStore,
        ws::EventBus,
    },
    modules::clinical::encounters,
    modules::people::{accounts, persons},
};

#[derive(Clone)]
pub struct DocumentsService {
    pool: PgPool,
    bus: EventBus,
    store: ObjectStore,
}

impl DocumentsService {
    pub fn new(pool: PgPool, bus: EventBus, store: ObjectStore) -> Self {
        Self { pool, bus, store }
    }

    pub async fn upload(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
        upload: DocumentUpload,
    ) -> AppResult<DocumentResponse> {
        let new = upload.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        persons::service::ensure_exists(&mut tx, actor.tenant_id, person_id).await?;
        if let Some(encounter_id) = new.encounter_id {
            let e = encounters::repository::find(&mut tx, actor.tenant_id, encounter_id)
                .await?
                .ok_or(AppError::NotFound("encounter"))?;
            if e.person_id != person_id {
                return Err(AppError::validation("That visit is not this patient's"));
            }
        }

        let id = Uuid::new_v4();
        let object_key = format!("documents/{}/{id}", actor.tenant_id);
        self.store
            .put(&object_key, new.bytes.clone(), new.content_type)
            .await
            .map_err(AppError::Internal)?;

        let doc = repo::insert(
            &mut tx,
            actor.tenant_id,
            person_id,
            id,
            &object_key,
            &new,
            actor.user_id,
        )
        .await?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "document.uploaded",
            "document",
            id,
            serde_json::json!({ "person_id": person_id, "doc_type": doc.doc_type, "size_bytes": doc.size_bytes }),
        )
        .await?;
        let files =
            accounts::repository::involving_person(&mut tx, actor.tenant_id, person_id).await?;
        accounts::service::announce_files(&mut tx, &self.bus, actor.tenant_id, files).await?;
        tx.commit().await?;
        Ok(doc)
    }

    pub async fn list(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
    ) -> AppResult<Vec<DocumentResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        persons::service::ensure_exists(&mut tx, actor.tenant_id, person_id).await?;
        let docs = repo::list(&mut tx, actor.tenant_id, person_id).await?;
        tx.commit().await?;
        Ok(docs)
    }

    pub async fn list_for_encounter(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
    ) -> AppResult<Vec<DocumentResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        encounters::repository::find(&mut tx, actor.tenant_id, encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;
        let docs = repo::list_for_encounter(&mut tx, actor.tenant_id, encounter_id).await?;
        tx.commit().await?;
        Ok(docs)
    }

    /// A short-lived link to download the file directly from object storage.
    pub async fn download_link(&self, actor: &TenantUser, id: Uuid) -> AppResult<DownloadLink> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let (_, object_key, filename) = repo::find_active(&mut tx, actor.tenant_id, id)
            .await?
            .ok_or(AppError::NotFound("document"))?;
        tx.commit().await?;
        let url = self
            .store
            .presigned_download_url(&object_key, &filename)
            .await
            .map_err(AppError::Internal)?;
        Ok(DownloadLink {
            url,
            expires_in_secs: self.store.download_ttl_secs(),
        })
    }

    /// The raw bytes and original filename — used only by the data subject
    /// export, which bundles them into a ZIP rather than handing out a
    /// download link. Not a substitute for `download_link`.
    pub async fn fetch_bytes(&self, actor: &TenantUser, id: Uuid) -> AppResult<(Vec<u8>, String)> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let (_, object_key, filename) = repo::find_active(&mut tx, actor.tenant_id, id)
            .await?
            .ok_or(AppError::NotFound("document"))?;
        tx.commit().await?;
        let bytes = self
            .store
            .get(&object_key)
            .await
            .map_err(AppError::Internal)?;
        Ok((bytes, filename))
    }

    /// Marks the document deleted. The row and the stored object both stay:
    /// nothing is actually removed.
    pub async fn delete(&self, actor: &TenantUser, id: Uuid) -> AppResult<()> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let person_id = repo::soft_delete(&mut tx, actor.tenant_id, id)
            .await?
            .ok_or(AppError::NotFound("document"))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "document.deleted",
            "document",
            id,
            serde_json::json!({ "person_id": person_id }),
        )
        .await?;
        let files =
            accounts::repository::involving_person(&mut tx, actor.tenant_id, person_id).await?;
        accounts::service::announce_files(&mut tx, &self.bus, actor.tenant_id, files).await?;
        tx.commit().await?;
        Ok(())
    }
}
