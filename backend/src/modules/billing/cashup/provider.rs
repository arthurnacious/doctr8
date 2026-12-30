//! A feed of a bank's statement lines. `StubBankStatementSource` is the
//! only implementation today, standing in for a real one (an OFX/CSV
//! download, or a bank's own open-banking API) until one is connected —
//! see DECISIONS.md.
//!
//! Like `era::source::RemittanceSource`, the trait is a pure function: real
//! IO (reading transactions still waiting on reconciliation, inserting the
//! lines, matching them) stays in `service.rs`.

use chrono::NaiveDate;
use uuid::Uuid;

/// A payment or scheme remittance that hasn't yet been reconciled against
/// a bank statement line.
#[derive(Debug, Clone)]
pub struct TransactionAwaitingReconciliation {
    #[allow(dead_code)]
    pub transaction_id: Uuid,
    pub txn_date: NaiveDate,
    pub amount_cents: i64,
    pub reference: Option<String>,
}

#[derive(Debug, Clone)]
pub struct BankLine {
    pub txn_date: NaiveDate,
    pub amount_cents: i64,
    pub reference: Option<String>,
    pub description: String,
}

pub trait BankStatementSource: Send + Sync + 'static {
    fn fetch(
        &self,
        unreconciled: &[TransactionAwaitingReconciliation],
    ) -> impl std::future::Future<Output = anyhow::Result<Vec<BankLine>>> + Send;
}

/// Echoes every transaction still waiting on reconciliation back as its own
/// deposit line (so most of an import auto-matches), and adds one real but
/// unexplained deposit that matches nothing on file — the same convention
/// `era::source::StubRemittanceSource` uses for its noise line, so a fresh
/// practice sees the unmatched review queue in use without waiting for a
/// real mismatch.
#[derive(Clone)]
pub struct StubBankStatementSource;

impl BankStatementSource for StubBankStatementSource {
    async fn fetch(
        &self,
        unreconciled: &[TransactionAwaitingReconciliation],
    ) -> anyhow::Result<Vec<BankLine>> {
        let mut lines: Vec<BankLine> = unreconciled
            .iter()
            .map(|t| BankLine {
                txn_date: t.txn_date,
                amount_cents: t.amount_cents,
                reference: t.reference.clone(),
                description: "Deposit".to_string(),
            })
            .collect();
        let noise_date = unreconciled
            .first()
            .map_or_else(|| chrono::Utc::now().date_naive(), |t| t.txn_date);
        lines.push(BankLine {
            txn_date: noise_date,
            amount_cents: 15000,
            reference: None,
            description: "Unknown deposit".to_string(),
        });
        Ok(lines)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn echoes_every_unreconciled_transaction_and_adds_a_noise_line() {
        let s = StubBankStatementSource;
        let date = NaiveDate::from_ymd_opt(2026, 1, 2).unwrap();
        let input = vec![
            TransactionAwaitingReconciliation {
                transaction_id: Uuid::nil(),
                txn_date: date,
                amount_cents: 5000,
                reference: Some("REF-1".into()),
            },
            TransactionAwaitingReconciliation {
                transaction_id: Uuid::nil(),
                txn_date: date,
                amount_cents: 7000,
                reference: None,
            },
        ];
        let lines = s.fetch(&input).await.unwrap();
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0].amount_cents, 5000);
        assert_eq!(lines[1].amount_cents, 7000);
        assert_eq!(lines[2].reference, None);
        assert_eq!(lines[2].description, "Unknown deposit");
    }

    #[tokio::test]
    async fn still_adds_the_noise_line_with_nothing_to_echo() {
        let s = StubBankStatementSource;
        let lines = s.fetch(&[]).await.unwrap();
        assert_eq!(lines.len(), 1);
    }
}
