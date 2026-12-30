use chrono::{DateTime, Utc};
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{AppointmentFilter, AppointmentResponse};

const ROW_COLUMNS: &str = "
    ap.id, ap.patient_id, pt.account_id, pt.dependant_code,
    per.first_name AS patient_first_name, per.last_name AS patient_last_name,
    ap.practitioner_id, pr.title AS practitioner_title, pr.first_name AS practitioner_first_name, pr.last_name AS practitioner_last_name,
    ap.location_id, loc.name AS location_name, ap.room_id, rm.name AS room_name,
    ap.appointment_type_id, at.name AS appointment_type_name, at.color AS appointment_type_color,
    ap.starts_at, ap.ends_at, ap.status, ap.cancel_reason, ap.notes, ap.overbooked,
    ap.status_changed_at, ap.created_at";

const ROW_JOINS: &str = "
    FROM appointments ap
    JOIN patients          pt  ON pt.tenant_id = ap.tenant_id  AND pt.id = ap.patient_id
    JOIN persons            per ON per.tenant_id = ap.tenant_id AND per.id = pt.person_id
    JOIN providers          pr  ON pr.tenant_id = ap.tenant_id  AND pr.id = ap.practitioner_id
    JOIN locations          loc ON loc.tenant_id = ap.tenant_id AND loc.id = ap.location_id
    LEFT JOIN rooms         rm  ON rm.tenant_id = ap.tenant_id  AND rm.id = ap.room_id
    JOIN appointment_types  at  ON at.tenant_id = ap.tenant_id  AND at.id = ap.appointment_type_id";

pub async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<AppointmentResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ROW_COLUMNS} {ROW_JOINS} WHERE ap.tenant_id = $1 AND ap.id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn list(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    f: &AppointmentFilter,
) -> Result<Vec<AppointmentResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ROW_COLUMNS} {ROW_JOINS}
          WHERE ap.tenant_id = $1 AND ap.starts_at < $3 AND ap.ends_at > $2
            AND ($4::uuid IS NULL OR ap.practitioner_id = $4)
            AND ($5::uuid IS NULL OR ap.location_id = $5)
            AND ($6::uuid IS NULL OR ap.patient_id = $6)
          ORDER BY ap.starts_at"
    ))
    .bind(tenant_id)
    .bind(f.from)
    .bind(f.to)
    .bind(f.practitioner_id)
    .bind(f.location_id)
    .bind(f.patient_id)
    .fetch_all(conn)
    .await
}

/// Existing, still-held bookings for a practitioner overlapping a range —
/// the friendly pre-check ahead of the exclusion constraint's authoritative
/// one. Excludes `exclude_id` (checking a reschedule against itself).
pub async fn practitioner_conflict(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Uuid,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    exclude_id: Option<Uuid>,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT EXISTS (
           SELECT 1 FROM appointments
            WHERE tenant_id = $1 AND practitioner_id = $2 AND NOT overbooked
              AND status NOT IN ('cancelled', 'no_show')
              AND starts_at < $4 AND ends_at > $3
              AND ($5::uuid IS NULL OR id <> $5)
         )",
    )
    .bind(tenant_id)
    .bind(practitioner_id)
    .bind(starts_at)
    .bind(ends_at)
    .bind(exclude_id)
    .fetch_one(conn)
    .await
}

pub async fn room_conflict(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    room_id: Uuid,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    exclude_id: Option<Uuid>,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT EXISTS (
           SELECT 1 FROM appointments
            WHERE tenant_id = $1 AND room_id = $2 AND NOT overbooked
              AND status NOT IN ('cancelled', 'no_show')
              AND starts_at < $4 AND ends_at > $3
              AND ($5::uuid IS NULL OR id <> $5)
         )",
    )
    .bind(tenant_id)
    .bind(room_id)
    .bind(starts_at)
    .bind(ends_at)
    .bind(exclude_id)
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
    room_id: Option<Uuid>,
    appointment_type_id: Uuid,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    status: &str,
    notes: Option<&str>,
    overbooked: bool,
    by: Uuid,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO appointments
           (tenant_id, patient_id, practitioner_id, location_id, room_id, appointment_type_id,
            starts_at, ends_at, status, notes, overbooked, status_changed_by, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $12)
         RETURNING id",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .bind(practitioner_id)
    .bind(location_id)
    .bind(room_id)
    .bind(appointment_type_id)
    .bind(starts_at)
    .bind(ends_at)
    .bind(status)
    .bind(notes)
    .bind(overbooked)
    .bind(by)
    .fetch_one(conn)
    .await
}

#[derive(sqlx::FromRow)]
pub struct AppointmentCore {
    pub practitioner_id: Uuid,
    pub room_id: Option<Uuid>,
    pub status: String,
    pub created_by: Option<Uuid>,
}

pub async fn find_core(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<AppointmentCore>, sqlx::Error> {
    sqlx::query_as("SELECT practitioner_id, room_id, status, created_by FROM appointments WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .fetch_optional(conn)
        .await
}

#[allow(clippy::too_many_arguments)]
pub async fn reschedule(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    practitioner_id: Uuid,
    room_id: Option<Uuid>,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    overbooked: bool,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE appointments
            SET practitioner_id = $3, room_id = $4, starts_at = $5, ends_at = $6, overbooked = $7
          WHERE tenant_id = $1 AND id = $2",
    )
    .bind(tenant_id)
    .bind(id)
    .bind(practitioner_id)
    .bind(room_id)
    .bind(starts_at)
    .bind(ends_at)
    .bind(overbooked)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn set_status(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    status: &str,
    cancel_reason: Option<&str>,
    by: Uuid,
    at: DateTime<Utc>,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE appointments
            SET status = $3, cancel_reason = $4, status_changed_by = $5, status_changed_at = $6
          WHERE tenant_id = $1 AND id = $2",
    )
    .bind(tenant_id)
    .bind(id)
    .bind(status)
    .bind(cancel_reason)
    .bind(by)
    .bind(at)
    .execute(conn)
    .await?;
    Ok(())
}

/// A practitioner's working hours and their date-range exceptions, for the
/// free-slots calculation — one round trip for the whole range.
#[derive(sqlx::FromRow, Clone)]
pub struct WorkingHourRow {
    pub location_id: Uuid,
    pub weekday: i16,
    pub starts_at: chrono::NaiveTime,
    pub ends_at: chrono::NaiveTime,
}

pub async fn working_hours_for(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Uuid,
    location_id: Option<Uuid>,
) -> Result<Vec<WorkingHourRow>, sqlx::Error> {
    sqlx::query_as(
        "SELECT location_id, weekday, starts_at, ends_at FROM working_hours
          WHERE tenant_id = $1 AND provider_id = $2 AND ($3::uuid IS NULL OR location_id = $3)",
    )
    .bind(tenant_id)
    .bind(practitioner_id)
    .bind(location_id)
    .fetch_all(conn)
    .await
}

#[derive(sqlx::FromRow, Clone)]
pub struct ExceptionRow {
    pub location_id: Uuid,
    pub provider_id: Option<Uuid>,
    pub date: chrono::NaiveDate,
    pub kind: String,
    pub starts_at: Option<chrono::NaiveTime>,
    pub ends_at: Option<chrono::NaiveTime>,
}

pub async fn exceptions_for(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Uuid,
    from: chrono::NaiveDate,
    to: chrono::NaiveDate,
) -> Result<Vec<ExceptionRow>, sqlx::Error> {
    sqlx::query_as(
        "SELECT location_id, provider_id, date, kind, starts_at, ends_at FROM working_hour_exceptions
          WHERE tenant_id = $1 AND date BETWEEN $2 AND $3 AND (provider_id = $4 OR provider_id IS NULL)",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .bind(practitioner_id)
    .fetch_all(conn)
    .await
}

pub async fn tenant_time_zone(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<String, sqlx::Error> {
    sqlx::query_scalar("SELECT time_zone FROM tenants WHERE id = $1")
        .bind(tenant_id)
        .fetch_one(conn)
        .await
}

/// Booked (held) ranges for a practitioner over a date range, for slicing
/// out of the available windows.
pub async fn booked_ranges(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Uuid,
    from: DateTime<Utc>,
    to: DateTime<Utc>,
) -> Result<Vec<(DateTime<Utc>, DateTime<Utc>)>, sqlx::Error> {
    sqlx::query_as(
        "SELECT starts_at, ends_at FROM appointments
          WHERE tenant_id = $1 AND practitioner_id = $2 AND status NOT IN ('cancelled', 'no_show')
            AND starts_at < $4 AND ends_at > $3",
    )
    .bind(tenant_id)
    .bind(practitioner_id)
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await
}
