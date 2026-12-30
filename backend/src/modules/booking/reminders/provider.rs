//! Sending a reminder goes through this trait, so a real SMS/WhatsApp/email
//! integration can replace the stub later without touching the scheduling or
//! dispatch logic. The stub never logs the patient's contact details or any
//! message content, only that a reminder went out.

use std::future::Future;

use uuid::Uuid;

use super::dto::Channel;

pub trait ReminderProvider: Send + Sync + 'static {
    fn send(
        &self,
        channel: Channel,
        appointment_id: Uuid,
    ) -> impl Future<Output = anyhow::Result<()>> + Send;
}

pub struct LoggingReminderProvider;

impl ReminderProvider for LoggingReminderProvider {
    async fn send(&self, channel: Channel, appointment_id: Uuid) -> anyhow::Result<()> {
        tracing::info!(%appointment_id, channel = channel.as_str(), "reminder sent (logging stub provider)");
        Ok(())
    }
}
