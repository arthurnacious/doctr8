use std::collections::HashMap;

use chrono::NaiveDate;
use sqlx::PgConnection;
use uuid::Uuid;

use super::{
    dto::EraLineResponse,
    source::{ClaimAwaitingPayment, ClaimLineAwaitingPayment, EraLine},
};

#[derive(sqlx::FromRow)]
struct ClaimRow {
    claim_id: Uuid,
    invoice_id: Uuid,
    switch_reference: Option<String>,
    member_number: Option<String>,
    due_cents: i64,
}

#[derive(sqlx::FromRow)]
struct LineRow {
    invoice_id: Uuid,
    invoice_line_id: Uuid,
    tariff_code: Option<String>,
    service_date: NaiveDate,
}

/// Every claim on this scheme still waiting on a payment, with the invoice
/// lines a scheme's response could name to identify it.
pub async fn claims_awaiting_payment(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    scheme_id: Uuid,
) -> Result<Vec<ClaimAwaitingPayment>, sqlx::Error> {
    let claims: Vec<ClaimRow> = sqlx::query_as(
        "SELECT c.id AS claim_id, c.invoice_id, c.switch_reference, m.membership_number AS member_number,
                coalesce(sum(e.amount_cents) FILTER (WHERE e.bucket = 'medical_aid'), 0)::bigint AS due_cents
           FROM claims c
           JOIN invoices i ON i.tenant_id = c.tenant_id AND i.id = c.invoice_id
           JOIN accounts a ON a.tenant_id = c.tenant_id AND a.id = i.account_id
           JOIN medical_aid_memberships m ON m.tenant_id = c.tenant_id AND m.id = a.membership_id
           LEFT JOIN transaction_entries e ON e.tenant_id = c.tenant_id AND e.invoice_id = i.id
          WHERE c.tenant_id = $1 AND m.scheme_id = $2
            AND c.status IN ('submitted', 'acknowledged', 'accepted', 'partly_paid')
          GROUP BY c.id, c.invoice_id, c.switch_reference, m.membership_number
         HAVING coalesce(sum(e.amount_cents) FILTER (WHERE e.bucket = 'medical_aid'), 0) > 0",
    )
    .bind(tenant_id)
    .bind(scheme_id)
    .fetch_all(&mut *conn)
    .await?;
    if claims.is_empty() {
        return Ok(Vec::new());
    }

    let invoice_ids: Vec<Uuid> = claims.iter().map(|c| c.invoice_id).collect();
    let lines: Vec<LineRow> = sqlx::query_as(
        "SELECT l.invoice_id, l.id AS invoice_line_id, tc.code AS tariff_code, l.service_date
           FROM invoice_lines l
           LEFT JOIN tariff_codes tc ON tc.id = l.tariff_code_id
          WHERE l.tenant_id = $1 AND l.invoice_id = ANY($2)
          ORDER BY l.invoice_id, l.line_no",
    )
    .bind(tenant_id)
    .bind(&invoice_ids)
    .fetch_all(conn)
    .await?;
    let mut by_invoice: HashMap<Uuid, Vec<ClaimLineAwaitingPayment>> = HashMap::new();
    for l in lines {
        by_invoice
            .entry(l.invoice_id)
            .or_default()
            .push(ClaimLineAwaitingPayment {
                invoice_line_id: l.invoice_line_id,
                tariff_code: l.tariff_code,
                service_date: l.service_date,
            });
    }

    Ok(claims
        .into_iter()
        .map(|c| ClaimAwaitingPayment {
            claim_id: c.claim_id,
            invoice_id: c.invoice_id,
            switch_reference: c.switch_reference,
            member_number: c.member_number,
            due_cents: c.due_cents,
            lines: by_invoice.remove(&c.invoice_id).unwrap_or_default(),
        })
        .collect())
}

/// A claim on this scheme matching either the switch reference, or the
/// member and a line's code and date — in that order of preference.
#[derive(sqlx::FromRow)]
pub struct MatchCandidate {
    #[allow(dead_code)]
    pub claim_id: Uuid,
    pub invoice_id: Uuid,
    pub account_id: Uuid,
    pub invoice_line_id: Option<Uuid>,
}

pub async fn find_by_switch_reference(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    scheme_id: Uuid,
    switch_reference: &str,
) -> Result<Option<MatchCandidate>, sqlx::Error> {
    sqlx::query_as(
        "SELECT c.id AS claim_id, c.invoice_id, i.account_id, NULL::uuid AS invoice_line_id
           FROM claims c
           JOIN invoices i ON i.tenant_id = c.tenant_id AND i.id = c.invoice_id
           JOIN accounts a ON a.tenant_id = c.tenant_id AND a.id = i.account_id
           JOIN medical_aid_memberships m ON m.tenant_id = c.tenant_id AND m.id = a.membership_id
          WHERE c.tenant_id = $1 AND m.scheme_id = $2 AND c.switch_reference = $3
            AND c.status IN ('submitted', 'acknowledged', 'accepted', 'partly_paid')",
    )
    .bind(tenant_id)
    .bind(scheme_id)
    .bind(switch_reference)
    .fetch_optional(conn)
    .await
}

pub async fn find_by_member_and_line(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    scheme_id: Uuid,
    member_number: &str,
    tariff_code: &str,
    service_date: NaiveDate,
) -> Result<Option<MatchCandidate>, sqlx::Error> {
    sqlx::query_as(
        "SELECT c.id AS claim_id, c.invoice_id, i.account_id, l.id AS invoice_line_id
           FROM claims c
           JOIN invoices i ON i.tenant_id = c.tenant_id AND i.id = c.invoice_id
           JOIN accounts a ON a.tenant_id = c.tenant_id AND a.id = i.account_id
           JOIN medical_aid_memberships m ON m.tenant_id = c.tenant_id AND m.id = a.membership_id
           JOIN invoice_lines l ON l.tenant_id = c.tenant_id AND l.invoice_id = i.id
           LEFT JOIN tariff_codes tc ON tc.id = l.tariff_code_id
          WHERE c.tenant_id = $1 AND m.scheme_id = $2 AND m.membership_number = $3
            AND tc.code = $4 AND l.service_date = $5
            AND c.status IN ('submitted', 'acknowledged', 'accepted', 'partly_paid')
          LIMIT 1",
    )
    .bind(tenant_id)
    .bind(scheme_id)
    .bind(member_number)
    .bind(tariff_code)
    .bind(service_date)
    .fetch_optional(conn)
    .await
}

pub async fn insert_line(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    remittance_id: Uuid,
    l: &EraLine,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO remittance_lines
                (tenant_id, remittance_id, switch_reference, member_number, service_date, tariff_code,
                 claimed_cents, paid_cents, reason_code, reason_text)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id",
    )
    .bind(tenant_id)
    .bind(remittance_id)
    .bind(&l.switch_reference)
    .bind(&l.member_number)
    .bind(l.service_date)
    .bind(&l.tariff_code)
    .bind(l.claimed_cents)
    .bind(l.paid_cents)
    .bind(&l.reason_code)
    .bind(&l.reason_text)
    .fetch_one(conn)
    .await
}

pub async fn mark_matched(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    invoice_id: Uuid,
    invoice_line_id: Option<Uuid>,
    transaction_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE remittance_lines SET status = 'matched', matched_invoice_id = $3, matched_invoice_line_id = $4, matched_transaction_id = $5
          WHERE tenant_id = $1 AND id = $2",
    )
    .bind(tenant_id)
    .bind(id)
    .bind(invoice_id)
    .bind(invoice_line_id)
    .bind(transaction_id)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn mark_ignored(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<u64, sqlx::Error> {
    Ok(sqlx::query("UPDATE remittance_lines SET status = 'ignored' WHERE tenant_id = $1 AND id = $2 AND status = 'unmatched'")
        .bind(tenant_id)
        .bind(id)
        .execute(conn)
        .await?
        .rows_affected())
}

const ERA_LINE_SELECT: &str = "
    SELECT rl.id, rl.remittance_id, r.reference AS remittance_reference, r.scheme_id, s.name AS scheme_name,
           rl.switch_reference, rl.member_number, rl.service_date, rl.tariff_code, rl.claimed_cents, rl.paid_cents,
           rl.reason_code, rl.reason_text, rl.status, rl.matched_invoice_id, rl.created_at
      FROM remittance_lines rl
      JOIN remittances r ON r.tenant_id = rl.tenant_id AND r.id = rl.remittance_id
      JOIN medical_schemes s ON s.id = r.scheme_id";

pub async fn list_lines(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    status: Option<&str>,
    limit: i64,
) -> Result<Vec<EraLineResponse>, sqlx::Error> {
    sqlx::query_as(&format!("{ERA_LINE_SELECT} WHERE rl.tenant_id = $1 AND ($2::text IS NULL OR rl.status = $2) ORDER BY rl.created_at DESC LIMIT $3"))
        .bind(tenant_id)
        .bind(status)
        .bind(limit)
        .fetch_all(conn)
        .await
}

pub async fn find_line(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<EraLineResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "{ERA_LINE_SELECT} WHERE rl.tenant_id = $1 AND rl.id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}
