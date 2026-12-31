use chrono::Utc;
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use super::{
    dto::{
        BillingState, BillingStatus, EncounterPatient, EncounterResponse, EncounterStatus,
        StartEncounterRequest,
    },
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult, on_unique},
        ws::{
            bus::EventBus,
            event::{Event, EventKind},
        },
    },
    modules::{
        access::tenants::dto::FileMode,
        billing::providers::{self, dto::ProviderKind},
        booking::{appointment_types, appointments, locations},
        people::{accounts, patients::repository as patients_repo, persons},
    },
};

const ENCOUNTER_UNIQUES: &[(&str, &str)] = &[(
    "encounters_open_per_patient_uq",
    "This patient already has an open consultation",
)];

#[derive(Clone)]
pub struct EncountersService {
    pool: PgPool,
    bus: EventBus,
}

impl EncountersService {
    pub fn new(pool: PgPool, bus: EventBus) -> Self {
        Self { pool, bus }
    }

    /// Starts a consultation for an existing patient. In a debtor-per-visit
    /// practice this opens a fresh account for the visit first (same person,
    /// new file) since that mode never reuses an account across visits.
    pub async fn start(
        &self,
        actor: &TenantUser,
        given_patient_id: Uuid,
        req: StartEncounterRequest,
    ) -> AppResult<EncounterResponse> {
        let t = actor.tenant_id;
        let by = actor.user_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        let lookup = repo::patient_lookup(&mut tx, t, given_patient_id)
            .await?
            .ok_or(AppError::NotFound("patient"))?;
        if persons::repository::is_processing_restricted(&mut tx, t, lookup.person_id).await? {
            return Err(AppError::Conflict(
                "A deletion request restricts processing of this record".into(),
            ));
        }
        let mode = FileMode::from_db(&lookup.file_mode).map_err(AppError::Internal)?;

        providers::service::usable(
            &mut tx,
            t,
            req.practitioner_id,
            Some(ProviderKind::Practice),
            "practitioner",
        )
        .await?;
        locations::service::usable(&mut tx, t, req.location_id).await?;
        if let Some(at_id) = req.appointment_type_id {
            let at = appointment_types::repository::find(&mut tx, t, at_id)
                .await?
                .ok_or(AppError::NotFound("appointment type"))?;
            if !at.is_active {
                return Err(AppError::validation("That appointment type is inactive"));
            }
        }

        let patient_id = if mode == FileMode::DebtorPerVisit
            && repo::patient_has_encounter(&mut tx, t, given_patient_id).await?
        {
            // This account already hosted a visit: a fresh one for this one.
            let account_no = accounts::repository::next_account_no(&mut tx, t).await?;
            let (account_id, _) =
                accounts::repository::insert(&mut tx, t, account_no, lookup.person_id, None, by)
                    .await?;
            patients_repo::insert(&mut tx, t, lookup.person_id, account_id, "00", by).await?
        } else {
            // A patient-per-file/family-per-file account, or a debtor-per-visit
            // one that's never had a visit yet (fresh off patient-file creation,
            // so it already *is* this visit's account).
            given_patient_id
        };

        if let Some(appointment_id) = req.appointment_id {
            appointments::service::mark_in_consultation(&mut tx, t, appointment_id, by).await?;
        }

        let id = repo::insert(
            &mut tx,
            t,
            patient_id,
            req.practitioner_id,
            req.location_id,
            req.appointment_type_id,
            req.appointment_id,
            by,
        )
        .await
        .map_err(on_unique(ENCOUNTER_UNIQUES))?;
        let row = repo::find(&mut tx, t, id).await?.ok_or_else(|| {
            AppError::Internal(anyhow::anyhow!("encounter vanished right after insert"))
        })?;

        if let Some(appointment_id) = req.appointment_id {
            self.bus
                .publish(
                    &mut tx,
                    &Event::new(t, EventKind::AppointmentChanged, appointment_id)
                        .status("in_consultation"),
                )
                .await?;
        }
        self.bus
            .publish(
                &mut tx,
                &Event::new(t, EventKind::EncounterStatusChanged, id)
                    .account(row.account_id)
                    .status(EncounterStatus::Open.as_str()),
            )
            .await?;
        audit::record(
            &mut tx,
            t,
            by,
            "encounter.started",
            "encounter",
            id,
            json!({"practitioner_id": req.practitioner_id, "location_id": req.location_id}),
        )
        .await?;

        let response = to_response(row, Vec::new());
        tx.commit().await?;
        tracing::info!(encounter_id = %id, "consultation started");
        Ok(response)
    }

    pub async fn get(&self, actor: &TenantUser, id: Uuid) -> AppResult<EncounterResponse> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = find(&mut tx, actor.tenant_id, id).await?;
        let tariffs = match row.appointment_type_id {
            Some(at_id) => repo::default_tariffs(&mut tx, actor.tenant_id, at_id).await?,
            None => Vec::new(),
        };
        tx.commit().await?;
        Ok(to_response(row, tariffs))
    }

    pub async fn list_for_person(
        &self,
        actor: &TenantUser,
        person_id: Uuid,
    ) -> AppResult<Vec<EncounterResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list_for_person(&mut tx, actor.tenant_id, person_id).await?;
        audit::record(
            &mut tx,
            actor.tenant_id,
            actor.user_id,
            "encounters.list_viewed",
            "person",
            person_id,
            json!({}),
        )
        .await?;
        tx.commit().await?;
        Ok(rows
            .into_iter()
            .map(|r| to_response(r, Vec::new()))
            .collect())
    }

    /// Recent completed encounters across the practice — the dashboard's
    /// "past consultations" list.
    pub async fn list_recent(
        &self,
        actor: &TenantUser,
        limit: Option<i64>,
    ) -> AppResult<Vec<EncounterResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows =
            repo::list_recent(&mut tx, actor.tenant_id, limit.unwrap_or(10).clamp(1, 50)).await?;
        tx.commit().await?;
        Ok(rows
            .into_iter()
            .map(|r| to_response(r, Vec::new()))
            .collect())
    }

    pub async fn complete(&self, actor: &TenantUser, id: Uuid) -> AppResult<EncounterResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = find(&mut tx, t, id).await?;
        require_open(&row)?;

        repo::complete(&mut tx, t, id, Utc::now()).await?;
        if let Some(appointment_id) = row.appointment_id {
            appointments::service::mark_completed(&mut tx, t, appointment_id, actor.user_id)
                .await?;
            self.bus
                .publish(
                    &mut tx,
                    &Event::new(t, EventKind::AppointmentChanged, appointment_id)
                        .status("completed"),
                )
                .await?;
        }
        self.bus
            .publish(
                &mut tx,
                &Event::new(t, EventKind::EncounterStatusChanged, id)
                    .account(row.account_id)
                    .status(EncounterStatus::Completed.as_str()),
            )
            .await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "encounter.completed",
            "encounter",
            id,
            json!({}),
        )
        .await?;

        let out = find(&mut tx, t, id).await?;
        let response = to_response(out, Vec::new());
        tx.commit().await?;
        Ok(response)
    }

    pub async fn cancel(&self, actor: &TenantUser, id: Uuid) -> AppResult<EncounterResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = find(&mut tx, t, id).await?;
        require_open(&row)?;

        repo::cancel(&mut tx, t, id).await?;
        self.bus
            .publish(
                &mut tx,
                &Event::new(t, EventKind::EncounterStatusChanged, id)
                    .account(row.account_id)
                    .status(EncounterStatus::Cancelled.as_str()),
            )
            .await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "encounter.cancelled",
            "encounter",
            id,
            json!({}),
        )
        .await?;

        let out = find(&mut tx, t, id).await?;
        let response = to_response(out, Vec::new());
        tx.commit().await?;
        Ok(response)
    }
}

async fn find(
    conn: &mut sqlx::PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> AppResult<repo::EncounterRow> {
    repo::find(conn, tenant_id, id)
        .await?
        .ok_or(AppError::NotFound("encounter"))
}

fn require_open(row: &repo::EncounterRow) -> AppResult<()> {
    let status = EncounterStatus::from_db(&row.status).map_err(AppError::Internal)?;
    if status != EncounterStatus::Open {
        return Err(AppError::Conflict(format!(
            "This consultation is already {}",
            row.status
        )));
    }
    Ok(())
}

fn to_response(
    r: repo::EncounterRow,
    default_tariff_codes: Vec<super::dto::TariffRef>,
) -> EncounterResponse {
    let (status, billing_id) = BillingState::from_db(r.draft_id, r.invoice_id);
    EncounterResponse {
        id: r.id,
        status: r.status,
        start_time: r.start_time,
        end_time: r.end_time,
        patient: EncounterPatient {
            patient_id: r.patient_id,
            account_id: r.account_id,
            dependant_code: r.dependant_code,
            person_id: r.person_id,
            first_name: r.first_name,
            last_name: r.last_name,
        },
        practitioner_id: r.practitioner_id,
        practitioner: providers::dto::display_name(
            r.practitioner_title.as_deref(),
            r.practitioner_first_name.as_deref(),
            &r.practitioner_last_name,
        ),
        location_id: r.location_id,
        location: r.location_name,
        appointment_type_id: r.appointment_type_id,
        appointment_id: r.appointment_id,
        default_tariff_codes,
        billing: BillingStatus {
            status,
            id: billing_id,
        },
        created_at: r.created_at,
    }
}
