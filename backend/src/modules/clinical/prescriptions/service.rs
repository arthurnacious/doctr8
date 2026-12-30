use serde_json::json;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use super::{
    dto::{
        AddItemRequest, ItemRow, PrescriptionItemResponse, PrescriptionPatient,
        PrescriptionResponse,
    },
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
    },
    modules::{
        access::tenants,
        billing::{
            providers,
            statements::dto::{StatementPractice, StatementProvider},
        },
        clinical::{allergies, encounters},
        coding,
    },
};

#[derive(Clone)]
pub struct PrescriptionsService {
    pool: PgPool,
}

impl PrescriptionsService {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn get(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
    ) -> AppResult<Option<PrescriptionResponse>> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let e = encounters::repository::find(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;
        let Some(p) = repo::find_by_encounter(&mut tx, t, encounter_id).await? else {
            tx.commit().await?;
            return Ok(None);
        };
        let out = build_response(&mut tx, t, p.id, &e).await?;
        tx.commit().await?;
        Ok(Some(out))
    }

    pub async fn add_item(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
        req: AddItemRequest,
    ) -> AppResult<PrescriptionResponse> {
        let new = req.validate()?;
        let t = actor.tenant_id;
        let by = actor.user_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let e = encounters::repository::find(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;
        coding::repository::find_nappi(&mut tx, &new.nappi_code)
            .await?
            .ok_or_else(|| AppError::validation("Unknown or inactive NAPPI code"))?;

        let prescription_id = match repo::find_by_encounter(&mut tx, t, encounter_id).await? {
            Some(p) => p.id,
            None => repo::insert(&mut tx, t, encounter_id, by).await?,
        };
        let item_id = repo::insert_item(&mut tx, t, prescription_id, &new, by).await?;
        audit::record(
            &mut tx,
            t,
            by,
            "prescription_item.added",
            "prescription_item",
            item_id,
            json!({"nappi_code": new.nappi_code}),
        )
        .await?;

        let out = build_response(&mut tx, t, prescription_id, &e).await?;
        tx.commit().await?;
        Ok(out)
    }

    pub async fn remove_item(&self, actor: &TenantUser, id: Uuid) -> AppResult<()> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if repo::delete_item(&mut tx, t, id).await? == 0 {
            return Err(AppError::NotFound("prescription item"));
        }
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "prescription_item.removed",
            "prescription_item",
            id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(())
    }

    /// Copies every chronic item from this person's last script (any
    /// earlier encounter) onto this one, creating the prescription if it
    /// doesn't exist yet. A no-op (not an error) if there's nothing to copy.
    pub async fn repeat_chronic(
        &self,
        actor: &TenantUser,
        encounter_id: Uuid,
    ) -> AppResult<PrescriptionResponse> {
        let t = actor.tenant_id;
        let by = actor.user_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let e = encounters::repository::find(&mut tx, t, encounter_id)
            .await?
            .ok_or(AppError::NotFound("encounter"))?;

        let chronic =
            repo::last_chronic_items_for_person(&mut tx, t, e.person_id, encounter_id).await?;
        let prescription_id = match repo::find_by_encounter(&mut tx, t, encounter_id).await? {
            Some(p) => p.id,
            None => repo::insert(&mut tx, t, encounter_id, by).await?,
        };
        let existing: std::collections::HashSet<String> =
            repo::list_items(&mut tx, t, prescription_id)
                .await?
                .into_iter()
                .map(|i| i.nappi_code)
                .collect();
        let mut copied = 0;
        for item in &chronic {
            if existing.contains(&item.nappi_code) {
                continue;
            }
            let new = super::dto::NewItem {
                nappi_code: item.nappi_code.clone(),
                dose: item.dose.clone(),
                frequency: item.frequency.clone(),
                duration: item.duration.clone(),
                quantity: item.quantity,
                repeats: item.repeats,
                is_chronic: true,
            };
            repo::insert_item(&mut tx, t, prescription_id, &new, by).await?;
            copied += 1;
        }
        audit::record(
            &mut tx,
            t,
            by,
            "prescription.repeated_chronic",
            "prescription",
            prescription_id,
            json!({"items_copied": copied}),
        )
        .await?;

        let out = build_response(&mut tx, t, prescription_id, &e).await?;
        tx.commit().await?;
        Ok(out)
    }
}

async fn build_response(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    prescription_id: Uuid,
    e: &encounters::repository::EncounterRow,
) -> AppResult<PrescriptionResponse> {
    let prescription = repo::find(conn, tenant_id, prescription_id)
        .await?
        .ok_or(AppError::NotFound("prescription"))?;
    let tenant = tenants::repository::find(conn, tenant_id)
        .await?
        .ok_or(AppError::NotFound("practice"))?;
    let prescriber = providers::service::find(conn, tenant_id, e.practitioner_id).await?;
    let active_allergies =
        allergies::repository::list_for_person(conn, tenant_id, e.person_id, false).await?;

    let rows = repo::list_items(conn, tenant_id, prescription_id).await?;
    let items = rows
        .into_iter()
        .map(|r| to_item_response(r, &active_allergies))
        .collect();

    Ok(PrescriptionResponse {
        id: prescription_id,
        encounter_id: e.id,
        practice: StatementPractice {
            name: tenant.name,
            pcns_number: tenant.pcns_number,
            details: tenant.details,
        },
        prescriber: StatementProvider {
            id: prescriber.id,
            name: prescriber.display_name(),
            practice_number: prescriber.practice_number,
            hpcsa_number: prescriber.hpcsa_number,
        },
        patient: PrescriptionPatient {
            first_name: e.first_name.clone(),
            last_name: e.last_name.clone(),
            dependant_code: e.dependant_code.clone(),
        },
        items,
        created_at: prescription.created_at,
    })
}

fn to_item_response(
    r: ItemRow,
    active_allergies: &[allergies::dto::AllergyResponse],
) -> PrescriptionItemResponse {
    let description_lower = r.description.to_lowercase();
    let allergy_warning = active_allergies
        .iter()
        .find(|a| description_lower.contains(&a.substance.to_lowercase()))
        .map(|a| a.substance.clone());
    PrescriptionItemResponse {
        id: r.id,
        nappi_code: r.nappi_code,
        description: r.description,
        dose: r.dose,
        frequency: r.frequency,
        duration: r.duration,
        quantity: r.quantity,
        repeats: r.repeats,
        is_chronic: r.is_chronic,
        allergy_warning,
        created_at: r.created_at,
    }
}
