use std::collections::HashMap;

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::FollowUpResponse;

/// One ledger entry for an open account, the raw material the service
/// buckets into ageing bands per account. Mirrors
/// `statements::repository::ledger`'s shape (every entry counts, aged by
/// its invoice's date, or the transaction's own date when it isn't tied to
/// one — a write-off or an unallocated payment), but practice-wide instead
/// of for one account.
#[derive(Debug, sqlx::FromRow)]
pub struct OpenEntryRow {
    pub account_id: Uuid,
    pub account_no: i64,
    pub guarantor_first_name: String,
    pub guarantor_last_name: String,
    pub scheme_id: Option<Uuid>,
    pub scheme_name: Option<String>,
    pub last_statement_at: Option<DateTime<Utc>>,
    pub treating_provider_id: Option<Uuid>,
    pub bucket: String,
    pub amount_cents: i64,
    pub age_from: NaiveDate,
}

/// Every entry posted on or before `as_of`, for every open account.
/// Practice-wide (no pagination): the service aggregates, filters and
/// paginates in memory, since the ageing bucket and other filters apply
/// after grouping by account.
pub async fn open_entries(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    as_of: NaiveDate,
) -> Result<Vec<OpenEntryRow>, sqlx::Error> {
    sqlx::query_as(
        "SELECT a.id AS account_id, a.account_no,
                gp.first_name AS guarantor_first_name, gp.last_name AS guarantor_last_name,
                sch.id AS scheme_id, sch.name AS scheme_name, a.last_statement_at,
                i.treating_provider_id, e.bucket, e.amount_cents,
                coalesce(i.invoice_date, o.txn_date, t.txn_date) AS age_from
           FROM accounts a
           JOIN persons gp ON gp.tenant_id = a.tenant_id AND gp.id = a.guarantor_person_id
           LEFT JOIN medical_aid_memberships m ON m.tenant_id = a.tenant_id AND m.id = a.membership_id
           LEFT JOIN medical_schemes sch ON sch.id = m.scheme_id
           JOIN transactions t ON t.tenant_id = a.tenant_id AND t.account_id = a.id AND t.txn_date <= $2
           JOIN transaction_entries e ON e.tenant_id = t.tenant_id AND e.transaction_id = t.id
           LEFT JOIN invoices i ON i.tenant_id = t.tenant_id AND i.id = e.invoice_id
           LEFT JOIN transactions o ON o.tenant_id = t.tenant_id AND o.id = t.reverses_transaction_id
          WHERE a.tenant_id = $1 AND a.status = 'open'",
    )
    .bind(tenant_id)
    .bind(as_of)
    .fetch_all(conn)
    .await
}

/// The most recent payment (scheme or patient) posted against each account.
pub async fn last_payment_dates(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<HashMap<Uuid, NaiveDate>, sqlx::Error> {
    let rows: Vec<(Uuid, NaiveDate)> = sqlx::query_as(
        "SELECT account_id, max(txn_date) AS last_payment_date
           FROM transactions
          WHERE tenant_id = $1 AND kind IN ('remittance', 'patient_payment')
          GROUP BY account_id",
    )
    .bind(tenant_id)
    .fetch_all(conn)
    .await?;
    Ok(rows.into_iter().collect())
}

pub async fn write_off_threshold_cents(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<i64, sqlx::Error> {
    sqlx::query_scalar("SELECT small_balance_write_off_threshold_cents FROM tenants WHERE id = $1")
        .bind(tenant_id)
        .fetch_one(conn)
        .await
}

pub async fn touch_last_statement_at(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    account_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE accounts SET last_statement_at = now() WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(account_id)
        .execute(conn)
        .await?;
    Ok(())
}

pub async fn member_exists(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    user_id: Uuid,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM memberships WHERE tenant_id = $1 AND user_id = $2 AND status = 'active')")
        .bind(tenant_id)
        .bind(user_id)
        .fetch_one(conn)
        .await
}

const FOLLOW_UP_SELECT: &str = "
    SELECT f.id, f.account_id, a.account_no, gp.first_name || ' ' || gp.last_name AS guarantor_name,
           f.note, f.next_action_date, f.assigned_to, u.full_name AS assigned_to_name,
           f.status, cu.full_name AS created_by_name, f.created_at, f.done_at
      FROM account_followups f
      JOIN accounts a ON a.tenant_id = f.tenant_id AND a.id = f.account_id
      JOIN persons gp ON gp.tenant_id = a.tenant_id AND gp.id = a.guarantor_person_id
      LEFT JOIN users u ON u.id = f.assigned_to
      LEFT JOIN users cu ON cu.id = f.created_by";

pub async fn insert_followup(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    account_id: Uuid,
    created_by: Uuid,
    note: &str,
    next_action_date: NaiveDate,
    assigned_to: Option<Uuid>,
) -> Result<Uuid, sqlx::Error> {
    sqlx::query_scalar(
        "INSERT INTO account_followups (tenant_id, account_id, note, next_action_date, assigned_to, created_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
    )
    .bind(tenant_id)
    .bind(account_id)
    .bind(note)
    .bind(next_action_date)
    .bind(assigned_to)
    .bind(created_by)
    .fetch_one(conn)
    .await
}

pub async fn find_followup(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<FollowUpResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "{FOLLOW_UP_SELECT} WHERE f.tenant_id = $1 AND f.id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn list_followups_for_account(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    account_id: Uuid,
) -> Result<Vec<FollowUpResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "{FOLLOW_UP_SELECT} WHERE f.tenant_id = $1 AND f.account_id = $2 ORDER BY f.status, f.next_action_date"
    ))
    .bind(tenant_id)
    .bind(account_id)
    .fetch_all(conn)
    .await
}

/// Open follow-ups due today or earlier, for one assignee (or unassigned,
/// when `assigned_to` is `None` — every open follow-up, for an owner/admin
/// view of the whole queue).
pub async fn due_followups(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    as_of: NaiveDate,
    assigned_to: Option<Uuid>,
) -> Result<Vec<FollowUpResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "{FOLLOW_UP_SELECT}
          WHERE f.tenant_id = $1 AND f.status = 'open' AND f.next_action_date <= $2
            AND ($3::uuid IS NULL OR f.assigned_to = $3)
          ORDER BY f.next_action_date"
    ))
    .bind(tenant_id)
    .bind(as_of)
    .bind(assigned_to)
    .fetch_all(conn)
    .await
}

pub async fn mark_followup_done(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<u64, sqlx::Error> {
    let r = sqlx::query(
        "UPDATE account_followups SET status = 'done', done_at = now()
          WHERE tenant_id = $1 AND id = $2 AND status = 'open'",
    )
    .bind(tenant_id)
    .bind(id)
    .execute(conn)
    .await?;
    Ok(r.rows_affected())
}
