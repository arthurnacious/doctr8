use chrono::NaiveDate;
use sqlx::PgConnection;
use uuid::Uuid;

use super::{
    dto::{BankLineResponse, CashUpResponse, MethodTotals},
    provider::{BankLine, TransactionAwaitingReconciliation},
};

/// What's actually been taken at a location on a day, by method: patient
/// payments less refunds paid back out. Medical aid remittances never pass
/// through a till, so they're not part of a cash-up.
pub async fn expected_totals(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    location_id: Uuid,
    business_date: NaiveDate,
) -> Result<MethodTotals, sqlx::Error> {
    #[derive(sqlx::FromRow)]
    struct Row {
        cash_cents: i64,
        card_cents: i64,
        eft_cents: i64,
    }
    let row: Row = sqlx::query_as(
        "SELECT
           (coalesce(sum(amount_cents) FILTER (WHERE kind = 'patient_payment' AND payment_method = 'cash'), 0)
          - coalesce(sum(amount_cents) FILTER (WHERE kind = 'refund' AND payment_method = 'cash'), 0))::bigint AS cash_cents,
           (coalesce(sum(amount_cents) FILTER (WHERE kind = 'patient_payment' AND payment_method = 'card'), 0)
          - coalesce(sum(amount_cents) FILTER (WHERE kind = 'refund' AND payment_method = 'card'), 0))::bigint AS card_cents,
           (coalesce(sum(amount_cents) FILTER (WHERE kind = 'patient_payment' AND payment_method = 'eft'), 0)
          - coalesce(sum(amount_cents) FILTER (WHERE kind = 'refund' AND payment_method = 'eft'), 0))::bigint AS eft_cents
         FROM transactions
        WHERE tenant_id = $1 AND location_id = $2 AND txn_date = $3 AND kind IN ('patient_payment', 'refund')",
    )
    .bind(tenant_id)
    .bind(location_id)
    .bind(business_date)
    .fetch_one(conn)
    .await?;
    Ok(MethodTotals {
        cash_cents: row.cash_cents,
        card_cents: row.card_cents,
        eft_cents: row.eft_cents,
    })
}

pub async fn find_cashup(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    location_id: Uuid,
    business_date: NaiveDate,
) -> Result<Option<CashUpResponse>, sqlx::Error> {
    sqlx::query_as(
        "SELECT id, location_id, business_date, counted_cash_cents, counted_card_cents, counted_eft_cents,
                expected_cash_cents, expected_card_cents, expected_eft_cents, variance_cents, notes, closed_at
           FROM cash_ups
          WHERE tenant_id = $1 AND location_id = $2 AND business_date = $3",
    )
    .bind(tenant_id)
    .bind(location_id)
    .bind(business_date)
    .fetch_optional(conn)
    .await
}

#[allow(clippy::too_many_arguments)]
pub async fn insert_cashup(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    location_id: Uuid,
    business_date: NaiveDate,
    counted: MethodTotals,
    expected: MethodTotals,
    variance_cents: i64,
    notes: Option<&str>,
    closed_by: Uuid,
) -> Result<CashUpResponse, sqlx::Error> {
    sqlx::query_as(
        "INSERT INTO cash_ups
                (tenant_id, location_id, business_date, counted_cash_cents, counted_card_cents, counted_eft_cents,
                 expected_cash_cents, expected_card_cents, expected_eft_cents, variance_cents, notes, closed_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id, location_id, business_date, counted_cash_cents, counted_card_cents, counted_eft_cents,
                   expected_cash_cents, expected_card_cents, expected_eft_cents, variance_cents, notes, closed_at",
    )
    .bind(tenant_id)
    .bind(location_id)
    .bind(business_date)
    .bind(counted.cash_cents)
    .bind(counted.card_cents)
    .bind(counted.eft_cents)
    .bind(expected.cash_cents)
    .bind(expected.card_cents)
    .bind(expected.eft_cents)
    .bind(variance_cents)
    .bind(notes)
    .bind(closed_by)
    .fetch_one(conn)
    .await
}

/// Patient payments and scheme remittances not yet linked to a bank
/// statement line, most recent first — what a fresh import has to work
/// with.
pub async fn unreconciled_transactions(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<TransactionAwaitingReconciliation>, sqlx::Error> {
    #[derive(sqlx::FromRow)]
    struct Row {
        id: Uuid,
        txn_date: NaiveDate,
        amount_cents: i64,
        reference: Option<String>,
    }
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT t.id, t.txn_date, t.amount_cents, t.reference
           FROM transactions t
          WHERE t.tenant_id = $1 AND t.kind IN ('patient_payment', 'remittance')
            AND NOT EXISTS (
              SELECT 1 FROM bank_statement_lines l
               WHERE l.tenant_id = t.tenant_id AND l.matched_transaction_id = t.id AND l.status = 'matched')
          ORDER BY t.txn_date DESC
          LIMIT 500",
    )
    .bind(tenant_id)
    .fetch_all(conn)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| TransactionAwaitingReconciliation {
            transaction_id: r.id,
            txn_date: r.txn_date,
            amount_cents: r.amount_cents,
            reference: r.reference,
        })
        .collect())
}

pub async fn insert_statement(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    reference: &str,
    created_by: Uuid,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar("INSERT INTO bank_statements (tenant_id, reference, created_by) VALUES ($1, $2, $3) RETURNING id")
        .bind(tenant_id)
        .bind(reference)
        .bind(created_by)
        .fetch_one(conn)
        .await
}

pub async fn insert_line(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    bank_statement_id: Uuid,
    l: &BankLine,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO bank_statement_lines (tenant_id, bank_statement_id, txn_date, amount_cents, reference, description)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(tenant_id)
    .bind(bank_statement_id)
    .bind(l.txn_date)
    .bind(l.amount_cents)
    .bind(&l.reference)
    .bind(&l.description)
    .fetch_one(conn)
    .await
}

/// A single unreconciled transaction for the same amount and reference, if
/// there's exactly one — an ambiguous match (zero or more than one) is
/// left for a person to resolve by hand instead of guessed at.
pub async fn find_by_reference(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    amount_cents: i64,
    reference: &str,
) -> Result<Option<Uuid>, sqlx::Error> {
    let ids: Vec<Uuid> = sqlx::query_scalar(
        "SELECT t.id FROM transactions t
          WHERE t.tenant_id = $1 AND t.kind IN ('patient_payment', 'remittance')
            AND t.amount_cents = $2 AND t.reference = $3
            AND NOT EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.tenant_id = t.tenant_id AND l.matched_transaction_id = t.id AND l.status = 'matched')
          LIMIT 2",
    )
    .bind(tenant_id)
    .bind(amount_cents)
    .bind(reference)
    .fetch_all(conn)
    .await?;
    Ok(if ids.len() == 1 { Some(ids[0]) } else { None })
}

pub async fn find_by_amount_date(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    amount_cents: i64,
    txn_date: NaiveDate,
) -> Result<Option<Uuid>, sqlx::Error> {
    let ids: Vec<Uuid> = sqlx::query_scalar(
        "SELECT t.id FROM transactions t
          WHERE t.tenant_id = $1 AND t.kind IN ('patient_payment', 'remittance')
            AND t.amount_cents = $2 AND t.txn_date = $3
            AND NOT EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.tenant_id = t.tenant_id AND l.matched_transaction_id = t.id AND l.status = 'matched')
          LIMIT 2",
    )
    .bind(tenant_id)
    .bind(amount_cents)
    .bind(txn_date)
    .fetch_all(conn)
    .await?;
    Ok(if ids.len() == 1 { Some(ids[0]) } else { None })
}

pub async fn transaction_exists_unmatched(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    transaction_id: Uuid,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT EXISTS (
           SELECT 1 FROM transactions t
            WHERE t.tenant_id = $1 AND t.id = $2
              AND NOT EXISTS (SELECT 1 FROM bank_statement_lines l WHERE l.tenant_id = t.tenant_id AND l.matched_transaction_id = t.id AND l.status = 'matched'))",
    )
    .bind(tenant_id)
    .bind(transaction_id)
    .fetch_one(conn)
    .await
}

pub async fn mark_matched(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    transaction_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE bank_statement_lines SET status = 'matched', matched_transaction_id = $3 WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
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
    Ok(sqlx::query("UPDATE bank_statement_lines SET status = 'ignored' WHERE tenant_id = $1 AND id = $2 AND status = 'unmatched'")
        .bind(tenant_id)
        .bind(id)
        .execute(conn)
        .await?
        .rows_affected())
}

const BANK_LINE_SELECT: &str = "
    SELECT l.id, l.bank_statement_id, s.reference AS statement_reference, l.txn_date, l.amount_cents,
           l.reference, l.description, l.status, l.matched_transaction_id, l.created_at
      FROM bank_statement_lines l
      JOIN bank_statements s ON s.tenant_id = l.tenant_id AND s.id = l.bank_statement_id";

pub async fn list_lines(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    status: Option<&str>,
) -> Result<Vec<BankLineResponse>, sqlx::Error> {
    sqlx::query_as(&format!("{BANK_LINE_SELECT} WHERE l.tenant_id = $1 AND ($2::text IS NULL OR l.status = $2) ORDER BY l.created_at DESC LIMIT 200"))
        .bind(tenant_id)
        .bind(status)
        .fetch_all(conn)
        .await
}

pub async fn find_line(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<BankLineResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "{BANK_LINE_SELECT} WHERE l.tenant_id = $1 AND l.id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}
