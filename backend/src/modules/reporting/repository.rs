use chrono::NaiveDate;
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{DayRow, RejectionReason, RevenueItem};
use crate::modules::billing::statements::repository::LedgerDbRow;

/// One day's numbers, computed live from the source tables — used both for
/// "today" (never read from the rollup) and by the nightly rollup itself
/// to work out what to write. `practitioner_id = None` means every
/// practitioner combined, which is also the only case that computes
/// `new_patient_files`/`new_dependants` (patients aren't tied to a
/// practitioner anywhere in this schema).
pub async fn day_metrics(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    day: NaiveDate,
) -> Result<DayRow, sqlx::Error> {
    let (billed_cents, collected_scheme_cents, collected_patient_cents, credit_notes_cents, claims_submitted, claims_accepted, claims_rejected): (
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
        i64,
    ) = sqlx::query_as(
        "SELECT
            COALESCE((SELECT SUM(total_cents)::bigint FROM invoices
                       WHERE tenant_id = $1 AND invoice_date = $2 AND ($3::uuid IS NULL OR treating_provider_id = $3)), 0),
            COALESCE((SELECT -SUM(e.amount_cents)::bigint FROM transaction_entries e
                       JOIN transactions t ON t.tenant_id = e.tenant_id AND t.id = e.transaction_id
                       JOIN invoices i ON i.tenant_id = e.tenant_id AND i.id = e.invoice_id
                      WHERE e.tenant_id = $1 AND t.txn_date = $2 AND t.kind IN ('patient_payment', 'refund', 'remittance')
                        AND e.bucket = 'medical_aid' AND ($3::uuid IS NULL OR i.treating_provider_id = $3)), 0),
            COALESCE((SELECT -SUM(e.amount_cents)::bigint FROM transaction_entries e
                       JOIN transactions t ON t.tenant_id = e.tenant_id AND t.id = e.transaction_id
                       JOIN invoices i ON i.tenant_id = e.tenant_id AND i.id = e.invoice_id
                      WHERE e.tenant_id = $1 AND t.txn_date = $2 AND t.kind IN ('patient_payment', 'refund', 'remittance')
                        AND e.bucket = 'patient' AND ($3::uuid IS NULL OR i.treating_provider_id = $3)), 0),
            COALESCE((SELECT SUM(cn.total_cents)::bigint FROM credit_notes cn
                       JOIN invoices i ON i.tenant_id = cn.tenant_id AND i.id = cn.invoice_id
                      WHERE cn.tenant_id = $1 AND cn.credit_date = $2 AND ($3::uuid IS NULL OR i.treating_provider_id = $3)), 0),
            COALESCE((SELECT COUNT(*) FROM claims c
                       JOIN invoices i ON i.tenant_id = c.tenant_id AND i.id = c.invoice_id
                      WHERE c.tenant_id = $1 AND c.submitted_date = $2 AND ($3::uuid IS NULL OR i.treating_provider_id = $3)), 0),
            COALESCE((SELECT COUNT(*) FROM claim_status_history h
                       JOIN claims c ON c.tenant_id = h.tenant_id AND c.id = h.claim_id
                       JOIN invoices i ON i.tenant_id = c.tenant_id AND i.id = c.invoice_id
                      WHERE h.tenant_id = $1 AND h.status = 'accepted' AND h.changed_at::date = $2
                        AND ($3::uuid IS NULL OR i.treating_provider_id = $3)), 0),
            COALESCE((SELECT COUNT(*) FROM claim_status_history h
                       JOIN claims c ON c.tenant_id = h.tenant_id AND c.id = h.claim_id
                       JOIN invoices i ON i.tenant_id = c.tenant_id AND i.id = c.invoice_id
                      WHERE h.tenant_id = $1 AND h.status = 'rejected' AND h.changed_at::date = $2
                        AND ($3::uuid IS NULL OR i.treating_provider_id = $3)), 0)",
    )
    .bind(tenant_id)
    .bind(day)
    .bind(practitioner_id)
    .fetch_one(&mut *conn)
    .await?;

    let (new_patient_files, new_dependants) = if practitioner_id.is_none() {
        let (files, deps): (i32, i32) = sqlx::query_as(
            "SELECT COUNT(*) FILTER (WHERE dependant_code = '00')::int, COUNT(*) FILTER (WHERE dependant_code <> '00')::int
               FROM patients WHERE tenant_id = $1 AND created_at::date = $2",
        )
        .bind(tenant_id)
        .bind(day)
        .fetch_one(&mut *conn)
        .await?;
        (Some(files), Some(deps))
    } else {
        (None, None)
    };

    Ok(DayRow {
        metric_date: day,
        billed_cents,
        collected_scheme_cents,
        collected_patient_cents,
        credit_notes_cents,
        claims_submitted: claims_submitted as i32,
        claims_accepted: claims_accepted as i32,
        claims_rejected: claims_rejected as i32,
        new_patient_files,
        new_dependants,
    })
}

/// Every active "practice" provider for a tenant — who the nightly rollup
/// writes a per-practitioner row for.
pub async fn practice_provider_ids(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<Uuid>, sqlx::Error> {
    sqlx::query_scalar("SELECT id FROM providers WHERE tenant_id = $1 AND kind = 'practice'")
        .bind(tenant_id)
        .fetch_all(conn)
        .await
}

pub async fn upsert_practitioner_metric(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Uuid,
    row: &DayRow,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO daily_metric (tenant_id, metric_date, practitioner_id, billed_cents, collected_scheme_cents,
                                    collected_patient_cents, credit_notes_cents, claims_submitted, claims_accepted,
                                    claims_rejected, rolled_up_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
         ON CONFLICT (tenant_id, metric_date, practitioner_id) WHERE practitioner_id IS NOT NULL DO UPDATE SET
           billed_cents = EXCLUDED.billed_cents, collected_scheme_cents = EXCLUDED.collected_scheme_cents,
           collected_patient_cents = EXCLUDED.collected_patient_cents, credit_notes_cents = EXCLUDED.credit_notes_cents,
           claims_submitted = EXCLUDED.claims_submitted, claims_accepted = EXCLUDED.claims_accepted,
           claims_rejected = EXCLUDED.claims_rejected, rolled_up_at = now()",
    )
    .bind(tenant_id)
    .bind(row.metric_date)
    .bind(practitioner_id)
    .bind(row.billed_cents)
    .bind(row.collected_scheme_cents)
    .bind(row.collected_patient_cents)
    .bind(row.credit_notes_cents)
    .bind(row.claims_submitted)
    .bind(row.claims_accepted)
    .bind(row.claims_rejected)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn upsert_practice_metric(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    row: &DayRow,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO daily_metric (tenant_id, metric_date, practitioner_id, billed_cents, collected_scheme_cents,
                                    collected_patient_cents, credit_notes_cents, new_patient_files, new_dependants,
                                    claims_submitted, claims_accepted, claims_rejected, rolled_up_at)
         VALUES ($1, $2, NULL, $3, $4, $5, $6, $7, $8, $9, $10, $11, now())
         ON CONFLICT (tenant_id, metric_date) WHERE practitioner_id IS NULL DO UPDATE SET
           billed_cents = EXCLUDED.billed_cents, collected_scheme_cents = EXCLUDED.collected_scheme_cents,
           collected_patient_cents = EXCLUDED.collected_patient_cents, credit_notes_cents = EXCLUDED.credit_notes_cents,
           new_patient_files = EXCLUDED.new_patient_files, new_dependants = EXCLUDED.new_dependants,
           claims_submitted = EXCLUDED.claims_submitted, claims_accepted = EXCLUDED.claims_accepted,
           claims_rejected = EXCLUDED.claims_rejected, rolled_up_at = now()",
    )
    .bind(tenant_id)
    .bind(row.metric_date)
    .bind(row.billed_cents)
    .bind(row.collected_scheme_cents)
    .bind(row.collected_patient_cents)
    .bind(row.credit_notes_cents)
    .bind(row.new_patient_files)
    .bind(row.new_dependants)
    .bind(row.claims_submitted)
    .bind(row.claims_accepted)
    .bind(row.claims_rejected)
    .execute(conn)
    .await?;
    Ok(())
}

/// Rolled-up days in `[from, to]`. `practitioner_id = None` reads the
/// practice-total row (`IS NOT DISTINCT FROM` so one query handles both).
pub async fn history_rows(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<DayRow>, sqlx::Error> {
    if from > to {
        return Ok(Vec::new());
    }
    sqlx::query_as(
        "SELECT metric_date, billed_cents, collected_scheme_cents, collected_patient_cents, credit_notes_cents,
                claims_submitted, claims_accepted, claims_rejected, new_patient_files, new_dependants
           FROM daily_metric
          WHERE tenant_id = $1 AND metric_date BETWEEN $2 AND $3 AND practitioner_id IS NOT DISTINCT FROM $4
          ORDER BY metric_date",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .bind(practitioner_id)
    .fetch_all(conn)
    .await
}

/// Every ledger entry across the whole practice (not one account) dated on
/// or before `as_of`, for debtors ageing. Same shape and the same ageing
/// logic as a single account's statement (`statements::service::ageing`).
pub async fn tenant_ledger(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    as_of: NaiveDate,
) -> Result<Vec<LedgerDbRow>, sqlx::Error> {
    sqlx::query_as(
        "SELECT t.id AS transaction_id, t.kind, t.txn_date, t.reference, t.receipt_no, t.notes, r.name AS reason_name,
                t.payment_method, t.reverses_transaction_id,
                (SELECT x.txn_date FROM transactions x
                  WHERE x.tenant_id = t.tenant_id AND x.reverses_transaction_id = t.id) AS reversed_on,
                coalesce(e.invoice_id, t.invoice_id) AS invoice_id, e.bucket, e.amount_cents,
                coalesce(i.invoice_date, o.txn_date, t.txn_date) AS age_from
           FROM transactions t
           LEFT JOIN transaction_entries e ON e.tenant_id = t.tenant_id AND e.transaction_id = t.id
           LEFT JOIN invoices i ON i.tenant_id = t.tenant_id AND i.id = coalesce(e.invoice_id, t.invoice_id)
           LEFT JOIN transactions o ON o.tenant_id = t.tenant_id AND o.id = t.reverses_transaction_id
           LEFT JOIN journal_reason_types r ON r.tenant_id = t.tenant_id AND r.id = t.reason_type_id
          WHERE t.tenant_id = $1 AND t.txn_date <= $2
            AND (e.id IS NOT NULL OR t.kind = 'claim_submitted')
            AND ($3::uuid IS NULL OR i.treating_provider_id = $3)
          ORDER BY t.txn_date, t.posted_at, t.id",
    )
    .bind(tenant_id)
    .bind(as_of)
    .bind(practitioner_id)
    .fetch_all(conn)
    .await
}

/// The cohort of claims submitted in `[from, to]`, bucketed by their
/// *current* status (so a claim counts as "accepted" or "paid" even though
/// it was only "submitted" within the window — this is a funnel of what
/// became of that cohort, read as of now, not a historical day-by-day count).
pub async fn claims_funnel(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<(String, i64, i64)>, sqlx::Error> {
    sqlx::query_as(
        "SELECT c.status, COUNT(*)::bigint, SUM(c.claimed_cents)::bigint
           FROM claims c
           JOIN invoices i ON i.tenant_id = c.tenant_id AND i.id = c.invoice_id
          WHERE c.tenant_id = $1 AND c.submitted_date BETWEEN $2 AND $3
            AND ($4::uuid IS NULL OR i.treating_provider_id = $4)
          GROUP BY c.status",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .bind(practitioner_id)
    .fetch_all(conn)
    .await
}

pub async fn rejection_reasons(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    from: NaiveDate,
    to: NaiveDate,
    limit: i64,
) -> Result<Vec<RejectionReason>, sqlx::Error> {
    sqlx::query_as(
        "SELECT COALESCE(c.status_reason, 'No reason given') AS reason, COUNT(*) AS count, SUM(c.claimed_cents)::bigint AS cents
           FROM claims c
           JOIN invoices i ON i.tenant_id = c.tenant_id AND i.id = c.invoice_id
          WHERE c.tenant_id = $1 AND c.status = 'rejected' AND c.submitted_date BETWEEN $2 AND $3
            AND ($4::uuid IS NULL OR i.treating_provider_id = $4)
          GROUP BY reason
          ORDER BY count DESC
          LIMIT $5",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .bind(practitioner_id)
    .bind(limit)
    .fetch_all(conn)
    .await
}

pub async fn revenue_by_practitioner(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<RevenueItem>, sqlx::Error> {
    sqlx::query_as(
        "SELECT p.id AS id, NULL::text AS code,
                btrim(COALESCE(p.title || ' ', '') || COALESCE(p.first_name || ' ', '') || p.last_name) AS label,
                SUM(i.total_cents)::bigint AS billed_cents
           FROM invoices i
           JOIN providers p ON p.tenant_id = i.tenant_id AND p.id = i.treating_provider_id
          WHERE i.tenant_id = $1 AND i.invoice_date BETWEEN $2 AND $3
          GROUP BY p.id, label
          ORDER BY billed_cents DESC",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await
}

pub async fn revenue_by_medical_aid(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<RevenueItem>, sqlx::Error> {
    sqlx::query_as(
        "SELECT ms.id AS id, ms.code AS code, COALESCE(ms.name, 'Private / self-pay') AS label,
                SUM(i.total_cents)::bigint AS billed_cents
           FROM invoices i
           LEFT JOIN medical_aid_memberships m ON m.tenant_id = i.tenant_id AND m.id = i.membership_id
           LEFT JOIN medical_schemes ms ON ms.id = m.scheme_id
          WHERE i.tenant_id = $1 AND i.invoice_date BETWEEN $2 AND $3
            AND ($4::uuid IS NULL OR i.treating_provider_id = $4)
          GROUP BY ms.id, ms.code, label
          ORDER BY billed_cents DESC",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .bind(practitioner_id)
    .fetch_all(conn)
    .await
}

pub async fn revenue_by_tariff(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    from: NaiveDate,
    to: NaiveDate,
    limit: i64,
) -> Result<Vec<RevenueItem>, sqlx::Error> {
    sqlx::query_as(
        "SELECT tc.id AS id, tc.code AS code, tc.description AS label, SUM(il.amount_cents)::bigint AS billed_cents
           FROM invoice_lines il
           JOIN invoices i ON i.tenant_id = il.tenant_id AND i.id = il.invoice_id
           JOIN tariff_codes tc ON tc.id = il.tariff_code_id
          WHERE il.tenant_id = $1 AND i.invoice_date BETWEEN $2 AND $3
            AND ($4::uuid IS NULL OR i.treating_provider_id = $4)
          GROUP BY tc.id, tc.code, label
          ORDER BY billed_cents DESC
          LIMIT $5",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .bind(practitioner_id)
    .bind(limit)
    .fetch_all(conn)
    .await
}

/// Billed amount per primary ICD-10 code (one per invoice line); the
/// service layer buckets these into chapters, since there's no chapter
/// column to `GROUP BY` in the database.
pub async fn revenue_by_icd10_code(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Option<Uuid>,
    from: NaiveDate,
    to: NaiveDate,
) -> Result<Vec<(String, i64)>, sqlx::Error> {
    sqlx::query_as(
        "SELECT ic.icd10_code, SUM(il.amount_cents)::bigint
           FROM invoice_line_icd10 ic
           JOIN invoice_lines il ON il.tenant_id = ic.tenant_id AND il.id = ic.line_id
           JOIN invoices i ON i.tenant_id = il.tenant_id AND i.id = il.invoice_id
          WHERE ic.tenant_id = $1 AND ic.position = 1 AND i.invoice_date BETWEEN $2 AND $3
            AND ($4::uuid IS NULL OR i.treating_provider_id = $4)
          GROUP BY ic.icd10_code",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .bind(practitioner_id)
    .fetch_all(conn)
    .await
}

/// Every tenant with at least one provider — who the nightly rollup runs for.
pub async fn all_tenant_ids(conn: &mut PgConnection) -> Result<Vec<Uuid>, sqlx::Error> {
    sqlx::query_scalar("SELECT id FROM tenants")
        .fetch_all(conn)
        .await
}
