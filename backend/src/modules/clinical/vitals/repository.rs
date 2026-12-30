use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{SaveVitalsRequest, VitalsRow, VitalsTrendPoint};

const COLUMNS: &str = "
    id, encounter_id, systolic_bp, diastolic_bp, pulse_bpm, temperature_celsius,
    weight_kg, height_cm, oxygen_saturation_pct, glucose_mmol_l, created_at, updated_at";

pub async fn find_by_encounter(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
) -> Result<Option<VitalsRow>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM vital_signs WHERE tenant_id = $1 AND encounter_id = $2"
    ))
    .bind(tenant_id)
    .bind(encounter_id)
    .fetch_optional(conn)
    .await
}

pub async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<VitalsRow>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM vital_signs WHERE tenant_id = $1 AND id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    encounter_id: Uuid,
    r: &SaveVitalsRequest,
    recorded_by: Uuid,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO vital_signs (
            tenant_id, encounter_id, systolic_bp, diastolic_bp, pulse_bpm, temperature_celsius,
            weight_kg, height_cm, oxygen_saturation_pct, glucose_mmol_l, recorded_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id",
    )
    .bind(tenant_id)
    .bind(encounter_id)
    .bind(r.systolic_bp)
    .bind(r.diastolic_bp)
    .bind(r.pulse_bpm)
    .bind(r.temperature_celsius)
    .bind(r.weight_kg)
    .bind(r.height_cm)
    .bind(r.oxygen_saturation_pct)
    .bind(r.glucose_mmol_l)
    .bind(recorded_by)
    .fetch_one(conn)
    .await
}

pub async fn update(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    r: &SaveVitalsRequest,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE vital_signs SET
            systolic_bp = $3, diastolic_bp = $4, pulse_bpm = $5, temperature_celsius = $6,
            weight_kg = $7, height_cm = $8, oxygen_saturation_pct = $9, glucose_mmol_l = $10
         WHERE tenant_id = $1 AND id = $2",
    )
    .bind(tenant_id)
    .bind(id)
    .bind(r.systolic_bp)
    .bind(r.diastolic_bp)
    .bind(r.pulse_bpm)
    .bind(r.temperature_celsius)
    .bind(r.weight_kg)
    .bind(r.height_cm)
    .bind(r.oxygen_saturation_pct)
    .bind(r.glucose_mmol_l)
    .execute(conn)
    .await?;
    Ok(())
}

/// Every past reading for this person, chronological — the trend chart.
pub async fn trend_for_person(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
) -> Result<Vec<VitalsTrendPoint>, sqlx::Error> {
    sqlx::query_as(
        "SELECT v.encounter_id, e.start_time AS recorded_at, v.systolic_bp, v.diastolic_bp, v.pulse_bpm,
                v.temperature_celsius, v.weight_kg, v.height_cm, v.oxygen_saturation_pct, v.glucose_mmol_l
           FROM vital_signs v
           JOIN encounters e ON e.tenant_id = v.tenant_id AND e.id = v.encounter_id
           JOIN patients   pt ON pt.tenant_id = e.tenant_id AND pt.id = e.patient_id
          WHERE v.tenant_id = $1 AND pt.person_id = $2
          ORDER BY e.start_time",
    )
    .bind(tenant_id)
    .bind(person_id)
    .fetch_all(conn)
    .await
}
