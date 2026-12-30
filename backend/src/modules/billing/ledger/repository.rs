use chrono::NaiveDate;
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{
    AccountDiscrepancy, AdjustmentRow, CollectionsRow, JournalEntryRow, KindTotal, LedgerClose,
};
use crate::modules::billing::transactions::repository as txn_repo;

/// Every account with any posted entries, and what those entries sum to per
/// bucket today -- a separate query from `txn_repo::account_totals` (used
/// by the live balance endpoint) so the two can be cross-checked.
pub async fn computed_account_totals(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<(Uuid, i64, i64, i64)>, sqlx::Error> {
    sqlx::query_as(
        "SELECT a.id, a.account_no,
                coalesce(sum(e.amount_cents) FILTER (WHERE e.bucket = 'medical_aid'), 0)::bigint,
                coalesce(sum(e.amount_cents) FILTER (WHERE e.bucket = 'patient' AND e.invoice_id IS NOT NULL), 0)::bigint
           FROM accounts a
           JOIN transaction_entries e ON e.tenant_id = a.tenant_id AND e.account_id = a.id
          WHERE a.tenant_id = $1
          GROUP BY a.id, a.account_no
          ORDER BY a.account_no",
    )
    .bind(tenant_id)
    .fetch_all(conn)
    .await
}

pub async fn balance_check(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<AccountDiscrepancy>, sqlx::Error> {
    let rows = computed_account_totals(conn, tenant_id).await?;
    let mut discrepancies = Vec::new();
    for (account_id, account_no, ledger_ma, ledger_pt) in rows {
        let (balance_ma, balance_pt, _unallocated) =
            txn_repo::account_totals(conn, tenant_id, account_id).await?;
        if ledger_ma != balance_ma || ledger_pt != balance_pt {
            discrepancies.push(AccountDiscrepancy {
                account_id,
                account_no,
                ledger_medical_aid_cents: ledger_ma,
                ledger_patient_cents: ledger_pt,
                balance_medical_aid_cents: balance_ma,
                balance_patient_cents: balance_pt,
            });
        }
    }
    Ok(discrepancies)
}

pub async fn count_accounts_with_entries(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT count(DISTINCT account_id) FROM transaction_entries WHERE tenant_id = $1",
    )
    .bind(tenant_id)
    .fetch_one(conn)
    .await
}

pub async fn kinds_summary(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<KindTotal>, sqlx::Error> {
    sqlx::query_as(
        "SELECT kind, count(*) AS txn_count, coalesce(sum(amount_cents), 0)::bigint AS amount_cents
           FROM transactions
          WHERE tenant_id = $1 AND txn_date BETWEEN $2 AND $3
          GROUP BY kind
          ORDER BY kind",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await
}

const JOURNAL_SELECT: &str = "
    SELECT t.id AS transaction_id, t.txn_date, t.posted_at, t.kind, t.account_id, a.account_no, t.amount_cents,
           t.payment_method, t.reference, r.name AS reason_name, u.full_name AS created_by_name
      FROM transactions t
      JOIN accounts a ON a.tenant_id = t.tenant_id AND a.id = t.account_id
      LEFT JOIN journal_reason_types r ON r.tenant_id = t.tenant_id AND r.id = t.reason_type_id
      LEFT JOIN users u ON u.id = t.created_by
     WHERE t.tenant_id = $1 AND t.txn_date BETWEEN $2 AND $3";

pub async fn journal_page(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    from: NaiveDate,
    to: NaiveDate,
    page: i64,
    page_size: i64,
) -> Result<(Vec<JournalEntryRow>, i64), sqlx::Error> {
    let total: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM transactions WHERE tenant_id = $1 AND txn_date BETWEEN $2 AND $3",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .fetch_one(&mut *conn)
    .await?;
    let items = sqlx::query_as(&format!(
        "{JOURNAL_SELECT} ORDER BY t.txn_date DESC, t.posted_at DESC LIMIT $4 OFFSET $5"
    ))
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .bind(page_size)
    .bind((page - 1) * page_size)
    .fetch_all(conn)
    .await?;
    Ok((items, total))
}

pub async fn collections(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<CollectionsRow>, sqlx::Error> {
    sqlx::query_as(
        "SELECT txn_date,
                (coalesce(sum(amount_cents) FILTER (WHERE kind = 'patient_payment' AND payment_method = 'cash'), 0)
               - coalesce(sum(amount_cents) FILTER (WHERE kind = 'refund' AND payment_method = 'cash'), 0))::bigint AS cash_cents,
                (coalesce(sum(amount_cents) FILTER (WHERE kind = 'patient_payment' AND payment_method = 'card'), 0)
               - coalesce(sum(amount_cents) FILTER (WHERE kind = 'refund' AND payment_method = 'card'), 0))::bigint AS card_cents,
                (coalesce(sum(amount_cents) FILTER (WHERE kind = 'patient_payment' AND payment_method = 'eft'), 0)
               - coalesce(sum(amount_cents) FILTER (WHERE kind = 'refund' AND payment_method = 'eft'), 0))::bigint AS eft_cents
           FROM transactions
          WHERE tenant_id = $1 AND txn_date BETWEEN $2 AND $3 AND kind IN ('patient_payment', 'refund')
          GROUP BY txn_date
          ORDER BY txn_date",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await
}

/// Practice-wide owed totals as of a date. Unlike `balance_check`'s
/// per-invoice comparison, this counts every patient-bucket entry
/// (allocated to an invoice or not), matching what
/// `transactions::service::balance` reports per account: unallocated
/// entries are credit balances and write-offs with no invoice to post
/// against, and they reduce what's actually outstanding.
pub async fn outstanding_totals(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    as_of: NaiveDate,
) -> Result<(i64, i64), sqlx::Error> {
    sqlx::query_as(
        "SELECT coalesce(sum(e.amount_cents) FILTER (WHERE e.bucket = 'medical_aid'), 0)::bigint,
                coalesce(sum(e.amount_cents) FILTER (WHERE e.bucket = 'patient'), 0)::bigint
           FROM transaction_entries e
           JOIN transactions t ON t.tenant_id = e.tenant_id AND t.id = e.transaction_id
          WHERE e.tenant_id = $1 AND t.txn_date <= $2",
    )
    .bind(tenant_id)
    .bind(as_of)
    .fetch_one(conn)
    .await
}

pub async fn invoiced_and_written_off(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<(i64, i64, i64), sqlx::Error> {
    sqlx::query_as(
        "SELECT
           coalesce(sum(amount_cents) FILTER (WHERE kind = 'invoice'), 0)::bigint AS invoiced_cents,
           coalesce(sum(amount_cents) FILTER (WHERE kind IN ('patient_payment', 'remittance')), 0)::bigint AS collected_cents,
           coalesce(sum(abs(amount_cents)) FILTER (WHERE kind IN ('journal', 'credit_note')), 0)::bigint AS written_off_cents
         FROM transactions
        WHERE tenant_id = $1 AND txn_date BETWEEN $2 AND $3",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .fetch_one(conn)
    .await
}

pub async fn adjustments(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<AdjustmentRow>, sqlx::Error> {
    sqlx::query_as(
        "SELECT t.id AS transaction_id, t.txn_date, t.kind, t.account_id, a.account_no, t.amount_cents,
                r.name AS reason_name, t.notes, u.full_name AS created_by_name
           FROM transactions t
           JOIN accounts a ON a.tenant_id = t.tenant_id AND a.id = t.account_id
           LEFT JOIN journal_reason_types r ON r.tenant_id = t.tenant_id AND r.id = t.reason_type_id
           LEFT JOIN users u ON u.id = t.created_by
          WHERE t.tenant_id = $1 AND t.txn_date BETWEEN $2 AND $3
            AND t.kind IN ('journal', 'liability_transfer', 'reversal')
          ORDER BY t.txn_date DESC, t.posted_at DESC",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await
}

// --- month-end close -----------------------------------------------------------------

pub async fn closed_through(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Option<NaiveDate>, sqlx::Error> {
    sqlx::query_scalar("SELECT max(period_end) FROM ledger_closes WHERE tenant_id = $1")
        .bind(tenant_id)
        .fetch_one(conn)
        .await
}

#[allow(clippy::too_many_arguments)]
pub async fn insert_close(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    period_end: NaiveDate,
    invoiced_cents: i64,
    collected_cents: i64,
    written_off_cents: i64,
    outstanding_medical_aid_cents: i64,
    outstanding_patient_cents: i64,
    closed_by: Uuid,
) -> Result<LedgerClose, sqlx::Error> {
    sqlx::query_as(
        "INSERT INTO ledger_closes (
           tenant_id, period_end, invoiced_cents, collected_cents, written_off_cents,
           outstanding_medical_aid_cents, outstanding_patient_cents, closed_by
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id, period_end, invoiced_cents, collected_cents, written_off_cents,
                   outstanding_medical_aid_cents, outstanding_patient_cents, closed_at",
    )
    .bind(tenant_id)
    .bind(period_end)
    .bind(invoiced_cents)
    .bind(collected_cents)
    .bind(written_off_cents)
    .bind(outstanding_medical_aid_cents)
    .bind(outstanding_patient_cents)
    .bind(closed_by)
    .fetch_one(conn)
    .await
}

pub async fn list_closes(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<LedgerClose>, sqlx::Error> {
    sqlx::query_as(
        "SELECT id, period_end, invoiced_cents, collected_cents, written_off_cents,
                outstanding_medical_aid_cents, outstanding_patient_cents, closed_at
           FROM ledger_closes
          WHERE tenant_id = $1
          ORDER BY period_end DESC",
    )
    .bind(tenant_id)
    .fetch_all(conn)
    .await
}
