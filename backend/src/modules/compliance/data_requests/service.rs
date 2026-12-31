use std::io::{Cursor, Write};

use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;
use zip::{ZipWriter, write::SimpleFileOptions};

use super::{
    dto::{DataRequestResponse, NewDataRequest, ResolveDataRequest},
    repository as repo,
};
use crate::{
    common::{audit, auth::TenantUser, db, error::AppError, error::AppResult},
    modules::{
        clinical::{
            allergies::service::AllergiesService,
            chronic_conditions::service::ChronicConditionsService,
            encounters::service::EncountersService, letters::service::LettersService,
            vitals::service::VitalsService,
        },
        people::{consent::service::ConsentService, documents::service::DocumentsService, persons},
    },
};

/// Everything held about a person: demographics, consent history, the
/// clinical areas the access log already tracks, and their documents.
/// Billing/account records aren't bundled yet — see docs/SECURITY-REVIEW.md.
#[derive(Clone)]
pub struct DataRequestsService {
    pool: PgPool,
    persons: persons::service::PersonsService,
    consent: ConsentService,
    encounters: EncountersService,
    vitals: VitalsService,
    allergies: AllergiesService,
    chronic_conditions: ChronicConditionsService,
    letters: LettersService,
    documents: DocumentsService,
}

impl DataRequestsService {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        pool: PgPool,
        persons: persons::service::PersonsService,
        consent: ConsentService,
        encounters: EncountersService,
        vitals: VitalsService,
        allergies: AllergiesService,
        chronic_conditions: ChronicConditionsService,
        letters: LettersService,
        documents: DocumentsService,
    ) -> Self {
        Self {
            pool,
            persons,
            consent,
            encounters,
            vitals,
            allergies,
            chronic_conditions,
            letters,
            documents,
        }
    }

    pub async fn create(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
        req: NewDataRequest,
    ) -> AppResult<DataRequestResponse> {
        let new = req.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        persons::service::ensure_exists(&mut tx, actor.tenant_id, person_id).await?;
        let rec = repo::insert(&mut tx, actor.tenant_id, person_id, &new, actor.user_id).await?;
        if new.request_type == "deletion" {
            persons::repository::restrict_processing(&mut tx, actor.tenant_id, person_id).await?;
        }
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "data_request.created",
            "person",
            person_id,
            json!({ "request_type": new.request_type }),
        )
        .await?;
        tx.commit().await?;
        Ok(rec)
    }

    pub async fn list_for_person(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
    ) -> AppResult<Vec<DataRequestResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        persons::service::ensure_exists(&mut tx, actor.tenant_id, person_id).await?;
        let rows = repo::list_for_person(&mut tx, actor.tenant_id, person_id).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn resolve(
        &self,
        actor: &TenantUser,
        id: Uuid,
        req: ResolveDataRequest,
    ) -> AppResult<DataRequestResponse> {
        let valid = req.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rec = repo::resolve(
            &mut tx,
            actor.tenant_id,
            id,
            valid.status,
            valid.resolution.as_deref(),
            actor.user_id,
        )
        .await?
        .ok_or(AppError::NotFound("data subject request"))?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "data_request.resolved",
            "person",
            rec.person_id,
            json!({ "status": valid.status }),
        )
        .await?;
        tx.commit().await?;
        Ok(rec)
    }

    /// Builds a ZIP of everything this module can reach for the person:
    /// `person.json`, `consent.json`, one JSON file per clinical area, and
    /// their documents under `documents/`. Recorded as a completed export
    /// request so it shows up in `list_for_person` and the access log.
    pub async fn export(&self, actor: &TenantUser, person_id: Uuid) -> AppResult<Vec<u8>> {
        let person = self.persons.get(actor, person_id).await?;
        let consent = self.consent.list(actor, person_id).await?;
        let encounters = self.encounters.list_for_person(actor, person_id).await?;
        let vitals = self.vitals.trend_for_person(actor, person_id).await?;
        let allergies = self
            .allergies
            .list_for_person(actor, person_id, true)
            .await?;
        let chronic_conditions = self
            .chronic_conditions
            .list_for_person(actor, person_id, true)
            .await?;
        let letters = self.letters.list_for_person(actor, person_id).await?;
        let documents = self.documents.list(actor, person_id).await?;

        let mut files = Vec::new();
        for doc in &documents {
            files.push((
                format!("documents/{}_{}", doc.id, doc.original_filename),
                self.documents.fetch_bytes(actor, doc.id).await?.0,
            ));
        }

        let buf = Cursor::new(Vec::new());
        let mut zip = ZipWriter::new(buf);
        write_json(&mut zip, "person.json", &person)?;
        write_json(&mut zip, "consent.json", &consent)?;
        write_json(&mut zip, "clinical/encounters.json", &encounters)?;
        write_json(&mut zip, "clinical/vitals.json", &vitals)?;
        write_json(&mut zip, "clinical/allergies.json", &allergies)?;
        write_json(
            &mut zip,
            "clinical/chronic_conditions.json",
            &chronic_conditions,
        )?;
        write_json(&mut zip, "clinical/letters.json", &letters)?;
        for (name, bytes) in &files {
            zip.start_file(name.as_str(), SimpleFileOptions::default())
                .map_err(|e| AppError::Internal(e.into()))?;
            zip.write_all(bytes)
                .map_err(|e| AppError::Internal(e.into()))?;
        }
        let buf = zip.finish().map_err(|e| AppError::Internal(e.into()))?;

        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        repo::insert_completed(&mut tx, actor.tenant_id, person_id, "export", actor.user_id)
            .await?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "data_request.exported",
            "person",
            person_id,
            json!({ "document_count": documents.len() }),
        )
        .await?;
        tx.commit().await?;

        Ok(buf.into_inner())
    }
}

fn write_json<T: serde::Serialize>(
    zip: &mut ZipWriter<Cursor<Vec<u8>>>,
    name: &str,
    value: &T,
) -> AppResult<()> {
    zip.start_file(name, SimpleFileOptions::default())
        .map_err(|e| AppError::Internal(e.into()))?;
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| AppError::Internal(e.into()))?;
    zip.write_all(&bytes)
        .map_err(|e| AppError::Internal(e.into()))?;
    Ok(())
}
