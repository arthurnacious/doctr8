use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{AppointmentTypeChanges, AppointmentTypeResponse, NewAppointmentType};

const SELECT: &str = "
    SELECT at.id, at.name, at.default_duration_mins, at.color, at.is_active, at.created_at, at.updated_at,
           COALESCE(array_agg(att.tariff_code_id ORDER BY att.position) FILTER (WHERE att.tariff_code_id IS NOT NULL), '{}')
             AS tariff_code_ids
      FROM appointment_types at
      LEFT JOIN appointment_type_tariffs att
        ON att.tenant_id = at.tenant_id AND att.appointment_type_id = at.id
";

pub async fn list(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    include_inactive: bool,
) -> Result<Vec<AppointmentTypeResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "{SELECT} WHERE at.tenant_id = $1 AND ($2 OR at.is_active) GROUP BY at.id ORDER BY lower(at.name)"
    ))
    .bind(tenant_id)
    .bind(include_inactive)
    .fetch_all(conn)
    .await
}

pub async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<AppointmentTypeResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "{SELECT} WHERE at.tenant_id = $1 AND at.id = $2 GROUP BY at.id"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

async fn set_tariffs(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    tariff_code_ids: &[Uuid],
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "DELETE FROM appointment_type_tariffs WHERE tenant_id = $1 AND appointment_type_id = $2",
    )
    .bind(tenant_id)
    .bind(id)
    .execute(&mut *conn)
    .await?;
    for (position, tariff_code_id) in tariff_code_ids.iter().enumerate() {
        sqlx::query(
            "INSERT INTO appointment_type_tariffs (tenant_id, appointment_type_id, tariff_code_id, position)
             VALUES ($1, $2, $3, $4)",
        )
        .bind(tenant_id)
        .bind(id)
        .bind(tariff_code_id)
        .bind(position as i16)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    new: &NewAppointmentType,
    by: Uuid,
) -> Result<AppointmentTypeResponse, sqlx::Error> {
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO appointment_types (tenant_id, name, default_duration_mins, color, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING id",
    )
    .bind(tenant_id)
    .bind(&new.name)
    .bind(new.default_duration_mins)
    .bind(&new.color)
    .bind(by)
    .fetch_one(&mut *conn)
    .await?;
    set_tariffs(conn, tenant_id, id, &new.tariff_code_ids).await?;
    Ok(find(conn, tenant_id, id).await?.expect("just inserted"))
}

pub async fn update(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    c: &AppointmentTypeChanges,
) -> Result<Option<AppointmentTypeResponse>, sqlx::Error> {
    sqlx::query(
        "UPDATE appointment_types SET
           name = COALESCE($3, name),
           default_duration_mins = COALESCE($4, default_duration_mins),
           color = COALESCE($5, color),
           is_active = COALESCE($6, is_active)
         WHERE tenant_id = $1 AND id = $2",
    )
    .bind(tenant_id)
    .bind(id)
    .bind(&c.name)
    .bind(c.default_duration_mins)
    .bind(&c.color)
    .bind(c.is_active)
    .execute(&mut *conn)
    .await?;
    if let Some(tariff_code_ids) = &c.tariff_code_ids {
        set_tariffs(conn, tenant_id, id, tariff_code_ids).await?;
    }
    find(conn, tenant_id, id).await
}
