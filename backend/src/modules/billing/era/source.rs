//! A feed of electronic remittance advices (ERA) from a scheme or switching
//! house. `StubRemittanceSource` is the only implementation today, standing
//! in for a real feed (Healthbridge, MediSwitch, or a scheme's own portal)
//! until one is connected — see DECISIONS.md.
//!
//! The trait is a pure function of "claims we're waiting to be paid for" to
//! "what the scheme sent back": real IO (reading the practice's own open
//! claims, posting the resulting allocations) stays in `service.rs`, so a
//! real implementation only has to turn claims into a remittance, exactly
//! like `claims::provider::SwitchProvider` turns a submission into an ack.

use chrono::NaiveDate;
use uuid::Uuid;

/// One invoice line a claim awaiting payment can be matched against.
#[derive(Debug, Clone)]
pub struct ClaimLineAwaitingPayment {
    /// Not read by the stub; a real source can echo it back to name the
    /// exact line it paid.
    #[allow(dead_code)]
    pub invoice_line_id: Uuid,
    pub tariff_code: Option<String>,
    pub service_date: NaiveDate,
}

/// A claim the practice has submitted and is waiting to hear about, with
/// enough on it for a scheme's feed to refer back to by any of switch
/// reference, member number, or a line's code and date.
#[derive(Debug, Clone)]
pub struct ClaimAwaitingPayment {
    /// Not read by the stub, which only ever sees its own tenant's open
    /// claims through `due_cents`/`switch_reference`; kept for a real
    /// source to log or correlate against.
    #[allow(dead_code)]
    pub claim_id: Uuid,
    #[allow(dead_code)]
    pub invoice_id: Uuid,
    pub switch_reference: Option<String>,
    pub member_number: Option<String>,
    /// What's still owed by the medical aid on this invoice right now.
    pub due_cents: i64,
    pub lines: Vec<ClaimLineAwaitingPayment>,
}

#[derive(Debug, Clone)]
pub struct EraLine {
    pub switch_reference: Option<String>,
    pub member_number: Option<String>,
    pub service_date: NaiveDate,
    pub tariff_code: String,
    pub claimed_cents: i64,
    pub paid_cents: i64,
    pub reason_code: Option<String>,
    pub reason_text: Option<String>,
}

#[derive(Debug, Clone)]
pub struct EraRemittance {
    /// Echoed back from the call; the service already has both, so a real
    /// source overriding them (a feed names its own reference) is the only
    /// reason these are read instead of reused directly.
    #[allow(dead_code)]
    pub reference: String,
    #[allow(dead_code)]
    pub received_date: NaiveDate,
    pub lines: Vec<EraLine>,
}

pub trait RemittanceSource: Send + Sync + 'static {
    fn remit(
        &self,
        reference: String,
        received_date: NaiveDate,
        claims: &[ClaimAwaitingPayment],
    ) -> impl std::future::Future<Output = anyhow::Result<EraRemittance>> + Send;
}

/// Pays every claim's full outstanding balance, except one whose cents end
/// in 50 (short-paid, same convention `claims::provider` uses) — and adds
/// one real but unexplained payment that matches nothing on file (a
/// genuine ERA has these: a member transposed, a practice number typo), so
/// a fresh practice sees the unmatched review queue in use without waiting
/// for a real mismatch. It carries actual cents, counted in the
/// remittance's total, because a line that didn't match still arrived with
/// real money behind it — there's something to allocate once a person
/// works out where it belongs.
#[derive(Clone)]
pub struct StubRemittanceSource;

impl RemittanceSource for StubRemittanceSource {
    async fn remit(
        &self,
        reference: String,
        received_date: NaiveDate,
        claims: &[ClaimAwaitingPayment],
    ) -> anyhow::Result<EraRemittance> {
        let mut lines: Vec<EraLine> = claims
            .iter()
            .filter(|c| c.due_cents > 0)
            .map(|c| {
                let short = c.due_cents % 100 == 50;
                let paid_cents = if short { c.due_cents / 2 } else { c.due_cents };
                let first = c.lines.first();
                EraLine {
                    switch_reference: c.switch_reference.clone(),
                    member_number: c.member_number.clone(),
                    service_date: first.map_or(received_date, |l| l.service_date),
                    tariff_code: first
                        .and_then(|l| l.tariff_code.clone())
                        .unwrap_or_default(),
                    claimed_cents: c.due_cents,
                    paid_cents,
                    reason_code: short.then(|| "S001".to_string()),
                    reason_text: short.then(|| "Short-paid: benefit limit reached".to_string()),
                }
            })
            .collect();
        lines.push(EraLine {
            switch_reference: None,
            member_number: Some("UNKNOWN".to_string()),
            service_date: received_date,
            tariff_code: "0000".to_string(),
            claimed_cents: 5000,
            paid_cents: 5000,
            reason_code: Some("U000".to_string()),
            reason_text: Some("No matching claim on file".to_string()),
        });
        Ok(EraRemittance {
            reference,
            received_date,
            lines,
        })
    }
}

#[cfg(test)]
mod tests {
    use chrono::NaiveDate;

    use super::*;

    fn claim(due_cents: i64) -> ClaimAwaitingPayment {
        ClaimAwaitingPayment {
            claim_id: Uuid::nil(),
            invoice_id: Uuid::nil(),
            switch_reference: Some("STUB-1".into()),
            member_number: Some("BH-1".into()),
            due_cents,
            lines: vec![ClaimLineAwaitingPayment {
                invoice_line_id: Uuid::nil(),
                tariff_code: Some("0190".into()),
                service_date: NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(),
            }],
        }
    }

    #[tokio::test]
    async fn pays_in_full_except_short_paid_and_always_adds_a_noise_line() {
        let s = StubRemittanceSource;
        let date = NaiveDate::from_ymd_opt(2026, 1, 2).unwrap();
        let r = s
            .remit("ERA-1".into(), date, &[claim(52000), claim(52050)])
            .await
            .unwrap();
        assert_eq!(r.lines.len(), 3);
        assert_eq!(r.lines[0].paid_cents, 52000);
        assert_eq!(r.lines[1].paid_cents, 26025);
        assert!(r.lines[1].reason_text.is_some());
        let noise = &r.lines[2];
        assert_eq!(
            (
                noise.switch_reference.as_deref(),
                noise.member_number.as_deref(),
                noise.paid_cents
            ),
            (None, Some("UNKNOWN"), 5000)
        );
    }

    #[tokio::test]
    async fn claims_with_nothing_due_are_skipped() {
        let s = StubRemittanceSource;
        let date = NaiveDate::from_ymd_opt(2026, 1, 2).unwrap();
        let r = s.remit("ERA-2".into(), date, &[claim(0)]).await.unwrap();
        assert_eq!(r.lines.len(), 1, "just the noise line");
    }
}
