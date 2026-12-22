use chrono::NaiveDate;
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{ClaimDetail, ClaimLineResponse, ClaimResponse, ClaimStatusEvent};

const CLAIM_SELECT: &str = "
    SELECT c.id, c.invoice_id, i.invoice_no, i.account_id, c.status, c.claimed_cents, c.submitted_date,
           c.status_reason, c.switch_reference, c.validated_at, c.resubmission_of, c.created_at, c.updated_at
      FROM claims c
      JOIN invoices i ON i.tenant_id = c.tenant_id AND i.id = c.invoice_id";

pub async fn insert_draft(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    invoice_id: Uuid,
    claimed_cents: i64,
    resubmission_of: Option<Uuid>,
    by: Uuid,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO claims (tenant_id, invoice_id, claimed_cents, resubmission_of, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING id",
    )
    .bind(tenant_id)
    .bind(invoice_id)
    .bind(claimed_cents)
    .bind(resubmission_of)
    .bind(by)
    .fetch_one(conn)
    .await
}

pub async fn insert_lines(conn: &mut PgConnection, tenant_id: Uuid, claim_id: Uuid, invoice_line_ids: &[Uuid]) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO claim_lines (tenant_id, claim_id, invoice_line_id)
         SELECT $1, $2, x FROM unnest($3::uuid[]) AS x",
    )
    .bind(tenant_id)
    .bind(claim_id)
    .bind(invoice_line_ids)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn find(conn: &mut PgConnection, tenant_id: Uuid, id: Uuid) -> Result<Option<ClaimResponse>, sqlx::Error> {
    sqlx::query_as(&format!("{CLAIM_SELECT} WHERE c.tenant_id = $1 AND c.id = $2")).bind(tenant_id).bind(id).fetch_optional(conn).await
}

/// Any claim on this invoice that isn't closed out (rejected/reversed) — at
/// most one may exist at a time (`claims_open_uq`).
pub async fn open_claim(conn: &mut PgConnection, tenant_id: Uuid, invoice_id: Uuid) -> Result<Option<ClaimResponse>, sqlx::Error> {
    sqlx::query_as(&format!("{CLAIM_SELECT} WHERE c.tenant_id = $1 AND c.invoice_id = $2 AND c.status NOT IN ('rejected', 'reversed')"))
        .bind(tenant_id)
        .bind(invoice_id)
        .fetch_optional(conn)
        .await
}

pub async fn claims_for(conn: &mut PgConnection, tenant_id: Uuid, invoice_id: Uuid) -> Result<Vec<ClaimResponse>, sqlx::Error> {
    sqlx::query_as(&format!("{CLAIM_SELECT} WHERE c.tenant_id = $1 AND c.invoice_id = $2 ORDER BY c.created_at")).bind(tenant_id).bind(invoice_id).fetch_all(conn).await
}

pub async fn list(conn: &mut PgConnection, tenant_id: Uuid, status: Option<&str>, limit: i64) -> Result<Vec<ClaimResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "{CLAIM_SELECT} WHERE c.tenant_id = $1 AND ($2::text IS NULL OR c.status = $2)
          ORDER BY c.updated_at DESC LIMIT $3"
    ))
    .bind(tenant_id)
    .bind(status)
    .bind(limit)
    .fetch_all(conn)
    .await
}

pub async fn lines_for(conn: &mut PgConnection, tenant_id: Uuid, claim_id: Uuid) -> Result<Vec<ClaimLineResponse>, sqlx::Error> {
    sqlx::query_as(
        "SELECT id, invoice_line_id, status, reason_code, reason_text, paid_cents
           FROM claim_lines WHERE tenant_id = $1 AND claim_id = $2 ORDER BY id",
    )
    .bind(tenant_id)
    .bind(claim_id)
    .fetch_all(conn)
    .await
}

pub async fn history_for(conn: &mut PgConnection, tenant_id: Uuid, claim_id: Uuid) -> Result<Vec<ClaimStatusEvent>, sqlx::Error> {
    sqlx::query_as(
        "SELECT status, reason, changed_at FROM claim_status_history
          WHERE tenant_id = $1 AND claim_id = $2 ORDER BY changed_at",
    )
    .bind(tenant_id)
    .bind(claim_id)
    .fetch_all(conn)
    .await
}

pub async fn detail(conn: &mut PgConnection, tenant_id: Uuid, id: Uuid) -> Result<Option<ClaimDetail>, sqlx::Error> {
    let Some(claim) = find(conn, tenant_id, id).await? else { return Ok(None) };
    let lines = lines_for(conn, tenant_id, id).await?;
    let history = history_for(conn, tenant_id, id).await?;
    Ok(Some(ClaimDetail { claim, lines, history }))
}

pub async fn set_status(conn: &mut PgConnection, tenant_id: Uuid, id: Uuid, status: &str, reason: Option<&str>) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE claims SET status = $3, status_reason = $4 WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .bind(status)
        .bind(reason)
        .execute(conn)
        .await?;
    Ok(())
}

pub async fn mark_validated(conn: &mut PgConnection, tenant_id: Uuid, id: Uuid) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE claims SET validated_at = now() WHERE tenant_id = $1 AND id = $2").bind(tenant_id).bind(id).execute(conn).await?;
    Ok(())
}

pub async fn mark_submitted(conn: &mut PgConnection, tenant_id: Uuid, id: Uuid, date: NaiveDate, switch_reference: &str) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE claims SET status = 'submitted', submitted_date = $3, switch_reference = $4 WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .bind(date)
        .bind(switch_reference)
        .execute(conn)
        .await?;
    Ok(())
}

pub struct LineResponse<'a> {
    pub status: &'a str,
    pub reason_code: Option<&'a str>,
    pub reason_text: Option<&'a str>,
    pub paid_cents: Option<i64>,
}

pub async fn set_line_response(conn: &mut PgConnection, tenant_id: Uuid, claim_id: Uuid, invoice_line_id: Uuid, r: &LineResponse<'_>) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE claim_lines SET status = $4, reason_code = $5, reason_text = $6, paid_cents = $7
          WHERE tenant_id = $1 AND claim_id = $2 AND invoice_line_id = $3",
    )
    .bind(tenant_id)
    .bind(claim_id)
    .bind(invoice_line_id)
    .bind(r.status)
    .bind(r.reason_code)
    .bind(r.reason_text)
    .bind(r.paid_cents)
    .execute(conn)
    .await?;
    Ok(())
}

// --- validation context -------------------------------------------------------------

pub struct ValidationLine {
    pub line_no: i16,
    pub service_date: NaiveDate,
    pub tariff_code_id: Option<Uuid>,
    pub assistant_provider_id: Option<Uuid>,
    pub has_assistant_modifier: bool,
    pub icd10: Vec<ValidationIcd10>,
    pub unknown_or_inactive_icd10: Vec<String>,
    pub inactive_modifiers: Vec<String>,
}

pub struct ValidationIcd10 {
    pub code: String,
    pub sex: Option<String>,
    pub min_age_years: Option<i16>,
    pub max_age_years: Option<i16>,
}

pub struct ValidationContext {
    pub patient_id: Uuid,
    pub total_cents: i64,
    pub authorisation_number: Option<String>,
    pub membership_id: Option<Uuid>,
    pub membership_valid_until: Option<NaiveDate>,
    pub patient_sex: Option<String>,
    pub patient_dob: Option<NaiveDate>,
    pub lines: Vec<ValidationLine>,
}

#[derive(sqlx::FromRow)]
struct HeadRow {
    patient_id: Uuid,
    total_cents: i64,
    authorisation_number: Option<String>,
    membership_id: Option<Uuid>,
    valid_until: Option<NaiveDate>,
    sex: Option<String>,
    date_of_birth: Option<NaiveDate>,
}

#[derive(sqlx::FromRow)]
struct LineRow {
    id: Uuid,
    line_no: i16,
    service_date: NaiveDate,
    tariff_code_id: Option<Uuid>,
    assistant_provider_id: Option<Uuid>,
}

#[derive(sqlx::FromRow)]
struct Icd10Row {
    icd10_code: String,
    sex: Option<String>,
    min_age_years: Option<i16>,
    max_age_years: Option<i16>,
    unknown_or_inactive: bool,
}

#[derive(sqlx::FromRow)]
struct ModifierRow {
    modifier_code: String,
    inactive: bool,
}

pub async fn validation_context(conn: &mut PgConnection, tenant_id: Uuid, invoice_id: Uuid) -> Result<Option<ValidationContext>, sqlx::Error> {
    let head: Option<HeadRow> = sqlx::query_as(
        "SELECT i.patient_id, i.total_cents, i.authorisation_number, i.membership_id, m.valid_until, pe.sex, pe.date_of_birth
           FROM invoices i
           JOIN patients pt ON pt.tenant_id = i.tenant_id AND pt.id = i.patient_id
           JOIN persons pe  ON pe.tenant_id = pt.tenant_id AND pe.id = pt.person_id
           LEFT JOIN medical_aid_memberships m ON m.tenant_id = i.tenant_id AND m.id = i.membership_id
          WHERE i.tenant_id = $1 AND i.id = $2",
    )
    .bind(tenant_id)
    .bind(invoice_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some(head) = head else { return Ok(None) };

    let line_rows: Vec<LineRow> = sqlx::query_as(
        "SELECT l.id, l.line_no, l.service_date, l.tariff_code_id, l.assistant_provider_id
           FROM invoice_lines l
          WHERE l.tenant_id = $1 AND l.invoice_id = $2
          ORDER BY l.line_no",
    )
    .bind(tenant_id)
    .bind(invoice_id)
    .fetch_all(&mut *conn)
    .await?;

    let mut lines = Vec::with_capacity(line_rows.len());
    for row in line_rows {
        let icd10_rows: Vec<Icd10Row> = sqlx::query_as(
            "SELECT li.icd10_code, i.sex, i.min_age_years, i.max_age_years, i.is_active IS NOT TRUE AS unknown_or_inactive
               FROM invoice_line_icd10 li
               LEFT JOIN icd10_codes i ON i.code = li.icd10_code
              WHERE li.tenant_id = $1 AND li.line_id = $2
              ORDER BY li.position",
        )
        .bind(tenant_id)
        .bind(row.id)
        .fetch_all(&mut *conn)
        .await?;
        let mut unknown_or_inactive_icd10 = Vec::new();
        let icd10 = icd10_rows
            .into_iter()
            .map(|r| {
                if r.unknown_or_inactive {
                    unknown_or_inactive_icd10.push(r.icd10_code.clone());
                }
                ValidationIcd10 { code: r.icd10_code, sex: r.sex, min_age_years: r.min_age_years, max_age_years: r.max_age_years }
            })
            .collect();

        let modifier_rows: Vec<ModifierRow> = sqlx::query_as(
            "SELECT lm.modifier_code, m.is_active IS NOT TRUE AS inactive
               FROM invoice_line_modifiers lm
               LEFT JOIN modifiers m ON m.code = lm.modifier_code
              WHERE lm.tenant_id = $1 AND lm.line_id = $2",
        )
        .bind(tenant_id)
        .bind(row.id)
        .fetch_all(&mut *conn)
        .await?;
        let has_assistant_modifier = modifier_rows.iter().any(|r| r.modifier_code == super::service::ASSISTANT_MODIFIER_CODE);
        let inactive_modifiers = modifier_rows.into_iter().filter(|r| r.inactive).map(|r| r.modifier_code).collect();

        lines.push(ValidationLine {
            line_no: row.line_no,
            service_date: row.service_date,
            tariff_code_id: row.tariff_code_id,
            assistant_provider_id: row.assistant_provider_id,
            has_assistant_modifier,
            icd10,
            unknown_or_inactive_icd10,
            inactive_modifiers,
        });
    }

    Ok(Some(ValidationContext {
        patient_id: head.patient_id,
        total_cents: head.total_cents,
        authorisation_number: head.authorisation_number,
        membership_id: head.membership_id,
        membership_valid_until: head.valid_until,
        patient_sex: head.sex,
        patient_dob: head.date_of_birth,
        lines,
    }))
}

/// Other open (or paid) claims for the same patient with a line on the same
/// tariff code and service date as one of `lines` — a likely duplicate
/// submission.
pub async fn duplicate_lines(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    patient_id: Uuid,
    exclude_invoice_id: Uuid,
    lines: &[(i16, NaiveDate, Option<Uuid>)],
) -> Result<Vec<i16>, sqlx::Error> {
    let (line_nos, dates, tariff_ids): (Vec<i16>, Vec<NaiveDate>, Vec<Option<Uuid>>) =
        lines.iter().map(|(n, d, t)| (*n, *d, *t)).fold((vec![], vec![], vec![]), |mut acc, (n, d, t)| {
            acc.0.push(n);
            acc.1.push(d);
            acc.2.push(t);
            acc
        });
    sqlx::query_scalar(
        "SELECT w.line_no
           FROM unnest($4::smallint[], $5::date[], $6::uuid[]) AS w(line_no, service_date, tariff_code_id)
          WHERE w.tariff_code_id IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM claims c
                JOIN invoices i2 ON i2.tenant_id = c.tenant_id AND i2.id = c.invoice_id
                JOIN invoice_lines l2 ON l2.tenant_id = c.tenant_id AND l2.invoice_id = i2.id
               WHERE c.tenant_id = $1 AND i2.patient_id = $2 AND i2.id <> $3
                 AND c.status NOT IN ('rejected', 'reversed')
                 AND l2.tariff_code_id = w.tariff_code_id AND l2.service_date = w.service_date
            )",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .bind(exclude_invoice_id)
    .bind(line_nos)
    .bind(dates)
    .bind(tariff_ids)
    .fetch_all(conn)
    .await
}

pub async fn membership_number_for(conn: &mut PgConnection, tenant_id: Uuid, invoice_id: Uuid) -> Result<Option<String>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT m.membership_number
           FROM invoices i
           JOIN medical_aid_memberships m ON m.tenant_id = i.tenant_id AND m.id = i.membership_id
          WHERE i.tenant_id = $1 AND i.id = $2",
    )
    .bind(tenant_id)
    .bind(invoice_id)
    .fetch_optional(conn)
    .await
}
