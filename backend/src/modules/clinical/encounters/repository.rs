use chrono::{DateTime, Utc};
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::TariffRef;

const ROW_COLUMNS: &str = "
    e.id, e.status, e.start_time, e.end_time, e.created_at,
    e.patient_id, pt.account_id, pt.dependant_code, per.id AS person_id, per.first_name, per.last_name,
    e.practitioner_id, pr.title AS practitioner_title, pr.first_name AS practitioner_first_name, pr.last_name AS practitioner_last_name,
    e.location_id, loc.name AS location_name, e.appointment_type_id, e.appointment_id,
    inv.id AS invoice_id, d.id AS draft_id";

const ROW_JOINS: &str = "
    FROM encounters e
    JOIN patients  pt  ON pt.tenant_id = e.tenant_id AND pt.id = e.patient_id
    JOIN persons   per ON per.tenant_id = e.tenant_id AND per.id = pt.person_id
    JOIN providers pr  ON pr.tenant_id = e.tenant_id AND pr.id = e.practitioner_id
    JOIN locations loc ON loc.tenant_id = e.tenant_id AND loc.id = e.location_id
    LEFT JOIN invoice_drafts d   ON d.tenant_id = e.tenant_id   AND d.encounter_id = e.id
    LEFT JOIN invoices       inv ON inv.tenant_id = e.tenant_id AND inv.encounter_id = e.id";

#[derive(sqlx::FromRow)]
pub struct EncounterRow {
    pub id: Uuid,
    pub status: String,
    pub start_time: DateTime<Utc>,
    pub end_time: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub patient_id: Uuid,
    pub account_id: Uuid,
    pub dependant_code: String,
    pub person_id: Uuid,
    pub first_name: String,
    pub last_name: String,
    pub practitioner_id: Uuid,
    pub practitioner_title: Option<String>,
    pub practitioner_first_name: Option<String>,
    pub practitioner_last_name: String,
    pub location_id: Uuid,
    pub location_name: String,
    pub appointment_type_id: Option<Uuid>,
    pub appointment_id: Option<Uuid>,
    pub invoice_id: Option<Uuid>,
    pub draft_id: Option<Uuid>,
}

/// What starting a consultation needs to know about the patient it's for.
#[derive(sqlx::FromRow)]
pub struct PatientLookup {
    pub person_id: Uuid,
    pub file_mode: String,
}

pub async fn patient_lookup(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    patient_id: Uuid,
) -> Result<Option<PatientLookup>, sqlx::Error> {
    sqlx::query_as(
        "SELECT pt.person_id, a.file_mode
           FROM patients pt
           JOIN accounts a ON a.tenant_id = pt.tenant_id AND a.id = pt.account_id
          WHERE pt.tenant_id = $1 AND pt.id = $2",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .fetch_optional(conn)
    .await
}

/// Whether this patient (this person, on this account) has ever had an
/// encounter before. A debtor-per-visit account fresh off patient-file
/// creation hasn't, and is itself this visit's account; a returning one has,
/// and needs a brand new account for the new visit.
pub async fn patient_has_encounter(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    patient_id: Uuid,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM encounters WHERE tenant_id = $1 AND patient_id = $2)",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .fetch_one(conn)
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    patient_id: Uuid,
    practitioner_id: Uuid,
    location_id: Uuid,
    appointment_type_id: Option<Uuid>,
    appointment_id: Option<Uuid>,
    created_by: Uuid,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO encounters (tenant_id, patient_id, practitioner_id, location_id, appointment_type_id, appointment_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .bind(practitioner_id)
    .bind(location_id)
    .bind(appointment_type_id)
    .bind(appointment_id)
    .bind(created_by)
    .fetch_one(conn)
    .await
}

/// The appointment type's own default tariff codes, in order, resolved to
/// their code and description.
pub async fn default_tariffs(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    appointment_type_id: Uuid,
) -> Result<Vec<TariffRef>, sqlx::Error> {
    sqlx::query_as(
        "SELECT tc.code_set, tc.code, tc.description
           FROM appointment_type_tariffs att
           JOIN tariff_codes tc ON tc.id = att.tariff_code_id
          WHERE att.tenant_id = $1 AND att.appointment_type_id = $2
          ORDER BY att.position",
    )
    .bind(tenant_id)
    .bind(appointment_type_id)
    .fetch_all(conn)
    .await
}

pub async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<EncounterRow>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ROW_COLUMNS} {ROW_JOINS} WHERE e.tenant_id = $1 AND e.id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

/// Every encounter for this person, across every account they've ever been
/// a patient on (debtor-per-visit practices open a new one each visit).
pub async fn list_for_person(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
) -> Result<Vec<EncounterRow>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ROW_COLUMNS} {ROW_JOINS} WHERE e.tenant_id = $1 AND per.id = $2 ORDER BY e.start_time DESC"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .fetch_all(conn)
    .await
}

/// Recent completed encounters across the whole practice, newest first —
/// the dashboard's "past consultations" list.
pub async fn list_recent(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    limit: i64,
) -> Result<Vec<EncounterRow>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ROW_COLUMNS} {ROW_JOINS}
          WHERE e.tenant_id = $1 AND e.status = 'completed'
          ORDER BY e.start_time DESC
          LIMIT $2"
    ))
    .bind(tenant_id)
    .bind(limit)
    .fetch_all(conn)
    .await
}

pub async fn complete(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    end_time: DateTime<Utc>,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE encounters SET status = 'completed', end_time = $3 WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .bind(end_time)
        .execute(conn)
        .await?;
    Ok(())
}

pub async fn cancel(conn: &mut PgConnection, tenant_id: Uuid, id: Uuid) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE encounters SET status = 'cancelled' WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .execute(conn)
        .await?;
    Ok(())
}
