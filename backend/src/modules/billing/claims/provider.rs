//! The switching house boundary. A real integration (Healthbridge,
//! MediSwitch, ...) implements `SwitchProvider` and replaces
//! `StubSwitchProvider`; see docs/DECISIONS.md for why the stub resolves
//! synchronously instead of modelling an async callback.

use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct SwitchSubmission {
    pub claim_id: Uuid,
    pub invoice_no: i64,
    pub claimed_cents: i64,
    /// Unused by the stub (which never checks membership); a real provider
    /// needs it to identify the member to the scheme.
    #[allow(dead_code)]
    pub scheme_membership_number: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SwitchOutcome {
    /// Accepted in full.
    Accepted,
    /// Accepted for less than claimed (the rest moves to the patient, or is
    /// written off, by practice staff afterwards — not automatic).
    PartlyPaid { paid_cents: i64 },
    Rejected {
        reason_code: &'static str,
        reason_text: &'static str,
    },
}

#[derive(Debug, Clone)]
pub struct SwitchAck {
    /// The switching house's own reference for this submission.
    pub reference: String,
    pub outcome: SwitchOutcome,
}

pub trait SwitchProvider: Send + Sync + 'static {
    fn submit(
        &self,
        submission: &SwitchSubmission,
    ) -> impl std::future::Future<Output = anyhow::Result<SwitchAck>> + Send;
}

/// Realistic rejection reasons a switching house might return.
const REJECTION_REASONS: &[(&str, &str)] = &[
    (
        "M023",
        "Member not found or inactive on the date of service",
    ),
    ("A011", "Pre-authorisation required but not provided"),
    ("D004", "Duplicate claim for this patient, code and date"),
    ("T019", "Tariff code not recognised by the scheme"),
];

/// Decides the outcome from the claimed amount's last two cents, so tests
/// get a deterministic, reproducible result just by choosing a price:
/// `.00` → accepted in full, `.50` → half paid, `.13` → rejected. Anything
/// else is accepted in full, the common case.
#[derive(Clone)]
pub struct StubSwitchProvider;

impl SwitchProvider for StubSwitchProvider {
    async fn submit(&self, submission: &SwitchSubmission) -> anyhow::Result<SwitchAck> {
        let last_two = (submission.claimed_cents % 100).unsigned_abs();
        let outcome = match last_two {
            50 => SwitchOutcome::PartlyPaid {
                paid_cents: submission.claimed_cents / 2,
            },
            13 => {
                let (code, text) = REJECTION_REASONS
                    [(submission.claimed_cents as usize / 100) % REJECTION_REASONS.len()];
                SwitchOutcome::Rejected {
                    reason_code: code,
                    reason_text: text,
                }
            }
            _ => SwitchOutcome::Accepted,
        };
        Ok(SwitchAck {
            reference: format!(
                "STUB-{}-{}",
                submission.invoice_no,
                submission.claim_id.simple()
            ),
            outcome,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn submission(claimed_cents: i64) -> SwitchSubmission {
        SwitchSubmission {
            claim_id: Uuid::nil(),
            invoice_no: 1,
            claimed_cents,
            scheme_membership_number: "M1".into(),
        }
    }

    #[tokio::test]
    async fn deterministic_from_the_claimed_amount() {
        let p = StubSwitchProvider;
        assert_eq!(
            p.submit(&submission(52000)).await.unwrap().outcome,
            SwitchOutcome::Accepted
        );
        assert_eq!(
            p.submit(&submission(52050)).await.unwrap().outcome,
            SwitchOutcome::PartlyPaid { paid_cents: 26025 }
        );
        assert!(matches!(
            p.submit(&submission(52013)).await.unwrap().outcome,
            SwitchOutcome::Rejected { .. }
        ));
    }
}
