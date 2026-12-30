//! Sending a statement goes through this trait, so a real email/post
//! integration can replace the stub later without touching the bulk-send
//! logic. The stub never logs the account holder's contact details, only
//! that a statement went out.

use uuid::Uuid;

pub trait StatementSender: Send + Sync + 'static {
    fn send(
        &self,
        account_id: Uuid,
    ) -> impl std::future::Future<Output = anyhow::Result<()>> + Send;
}

#[derive(Clone)]
pub struct LoggingStatementSender;

impl StatementSender for LoggingStatementSender {
    async fn send(&self, account_id: Uuid) -> anyhow::Result<()> {
        tracing::info!(%account_id, "statement sent (logging stub provider)");
        Ok(())
    }
}
