use chrono::{DateTime, Utc};
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{ItemRow, NewItem};

#[derive(sqlx::FromRow)]
pub struct PrescriptionRow {
    pub id: Uuid,
    pub created_at: DateTime<Utc>,
}

pub async fn find_by_encounter(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
) -> Result<Option<PrescriptionRow>, sqlx::Error> {
    sqlx::query_as(
        "SELECT id, created_at FROM prescriptions WHERE tenant_id = $1 AND encounter_id = $2",
    )
    .bind(tenant_id)
    .bind(encounter_id)
    .fetch_optional(conn)
    .await
}

pub async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<PrescriptionRow>, sqlx::Error> {
    sqlx::query_as("SELECT id, created_at FROM prescriptions WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .fetch_optional(conn)
        .await
}

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
    created_by: Uuid,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar("INSERT INTO prescriptions (tenant_id, encounter_id, created_by) VALUES ($1, $2, $3) RETURNING id")
        .bind(tenant_id)
        .bind(encounter_id)
        .bind(created_by)
        .fetch_one(conn)
        .await
}

const ITEM_COLUMNS: &str = "
    pi.id, pi.nappi_code, n.description, pi.dose, pi.frequency, pi.duration,
    pi.quantity, pi.repeats, pi.is_chronic, pi.created_at";
const ITEM_FROM: &str = "FROM prescription_items pi JOIN nappi_codes n ON n.code = pi.nappi_code";

pub async fn list_items(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    prescription_id: Uuid,
) -> Result<Vec<ItemRow>, sqlx::Error> {
    sqlx::query_as(&format!("SELECT {ITEM_COLUMNS} {ITEM_FROM} WHERE pi.tenant_id = $1 AND pi.prescription_id = $2 ORDER BY pi.created_at"))
        .bind(tenant_id)
        .bind(prescription_id)
        .fetch_all(conn)
        .await
}

pub async fn insert_item(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    prescription_id: Uuid,
    n: &NewItem,
    created_by: Uuid,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO prescription_items (tenant_id, prescription_id, nappi_code, dose, frequency, duration, quantity, repeats, is_chronic, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING id",
    )
    .bind(tenant_id)
    .bind(prescription_id)
    .bind(&n.nappi_code)
    .bind(&n.dose)
    .bind(&n.frequency)
    .bind(&n.duration)
    .bind(n.quantity)
    .bind(n.repeats)
    .bind(n.is_chronic)
    .bind(created_by)
    .fetch_one(conn)
    .await
}

pub async fn delete_item(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<u64, sqlx::Error> {
    Ok(
        sqlx::query("DELETE FROM prescription_items WHERE tenant_id = $1 AND id = $2")
            .bind(tenant_id)
            .bind(id)
            .execute(conn)
            .await?
            .rows_affected(),
    )
}

/// The chronic items from this person's most recent *other* prescription —
/// "repeat chronic medicines" copies these onto a new script.
pub async fn last_chronic_items_for_person(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
    excluding_encounter_id: Uuid,
) -> Result<Vec<ItemRow>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {ITEM_COLUMNS}
           FROM prescription_items pi
           JOIN nappi_codes n ON n.code = pi.nappi_code
           JOIN prescriptions p ON p.tenant_id = pi.tenant_id AND p.id = pi.prescription_id
           JOIN encounters e ON e.tenant_id = p.tenant_id AND e.id = p.encounter_id
           JOIN patients pt ON pt.tenant_id = e.tenant_id AND pt.id = e.patient_id
          WHERE pi.tenant_id = $1 AND pt.person_id = $2 AND e.id != $3 AND pi.is_chronic
            AND p.id = (
              SELECT p2.id FROM prescriptions p2
                JOIN encounters e2 ON e2.tenant_id = p2.tenant_id AND e2.id = p2.encounter_id
                JOIN patients pt2 ON pt2.tenant_id = e2.tenant_id AND pt2.id = e2.patient_id
               WHERE p2.tenant_id = $1 AND pt2.person_id = $2 AND e2.id != $3
                 AND EXISTS (SELECT 1 FROM prescription_items x WHERE x.tenant_id = p2.tenant_id AND x.prescription_id = p2.id AND x.is_chronic)
               ORDER BY e2.start_time DESC
               LIMIT 1
            )
          ORDER BY pi.created_at"
    ))
    .bind(tenant_id)
    .bind(person_id)
    .bind(excluding_encounter_id)
    .fetch_all(conn)
    .await
}
