use chrono::NaiveDate;
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{
    NewWorkingHour, NewWorkingHourException, WorkingHourExceptionResponse, WorkingHourResponse,
};

const HOUR_COLUMNS: &str =
    "id, provider_id, location_id, weekday, starts_at, ends_at, created_at, updated_at";
const EXCEPTION_COLUMNS: &str =
    "id, provider_id, location_id, date, kind, starts_at, ends_at, note, created_at";

pub async fn list(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    provider_id: Uuid,
    location_id: Option<Uuid>,
) -> Result<Vec<WorkingHourResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {HOUR_COLUMNS} FROM working_hours
          WHERE tenant_id = $1 AND provider_id = $2 AND ($3::uuid IS NULL OR location_id = $3)
          ORDER BY weekday, starts_at"
    ))
    .bind(tenant_id)
    .bind(provider_id)
    .bind(location_id)
    .fetch_all(conn)
    .await
}

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    provider_id: Uuid,
    new: &NewWorkingHour,
    by: Uuid,
) -> Result<WorkingHourResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO working_hours (tenant_id, provider_id, location_id, weekday, starts_at, ends_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING {HOUR_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(provider_id)
    .bind(new.location_id)
    .bind(new.weekday)
    .bind(new.starts_at)
    .bind(new.ends_at)
    .bind(by)
    .fetch_one(conn)
    .await
}

pub async fn delete(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<WorkingHourResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "DELETE FROM working_hours WHERE tenant_id = $1 AND id = $2 RETURNING {HOUR_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn list_exceptions(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    provider_id: Option<Uuid>,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<WorkingHourExceptionResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {EXCEPTION_COLUMNS} FROM working_hour_exceptions
          WHERE tenant_id = $1 AND date BETWEEN $2 AND $3
            AND ($4::uuid IS NULL OR provider_id = $4 OR provider_id IS NULL)
          ORDER BY date"
    ))
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .bind(provider_id)
    .fetch_all(conn)
    .await
}

pub async fn insert_exception(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    location_id: Uuid,
    new: &NewWorkingHourException,
    by: Uuid,
) -> Result<WorkingHourExceptionResponse, sqlx::Error> {
    sqlx::query_as(&format!(
        "INSERT INTO working_hour_exceptions (tenant_id, provider_id, location_id, date, kind, starts_at, ends_at, note, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING {EXCEPTION_COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(new.provider_id)
    .bind(location_id)
    .bind(new.date)
    .bind(new.kind)
    .bind(new.starts_at)
    .bind(new.ends_at)
    .bind(&new.note)
    .bind(by)
    .fetch_one(conn)
    .await
}

pub async fn delete_exception(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<WorkingHourExceptionResponse>, sqlx::Error> {
    sqlx::query_as(&format!("DELETE FROM working_hour_exceptions WHERE tenant_id = $1 AND id = $2 RETURNING {EXCEPTION_COLUMNS}"))
        .bind(tenant_id)
        .bind(id)
        .fetch_optional(conn)
        .await
}
