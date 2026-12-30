use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::error::{AppError, AppResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Channel {
    Sms,
    Whatsapp,
    Email,
}

impl Channel {
    pub fn as_str(self) -> &'static str {
        match self {
            Channel::Sms => "sms",
            Channel::Whatsapp => "whatsapp",
            Channel::Email => "email",
        }
    }

    pub fn from_db(value: &str) -> AppResult<Self> {
        match value {
            "sms" => Ok(Channel::Sms),
            "whatsapp" => Ok(Channel::Whatsapp),
            "email" => Ok(Channel::Email),
            other => Err(AppError::Internal(anyhow::anyhow!(
                "unknown reminder channel {other}"
            ))),
        }
    }
}

fn lead_minutes(value: i32) -> AppResult<i32> {
    if !(1..=10_080).contains(&value) {
        return Err(AppError::validation(
            "lead_minutes must be between 1 and 10080 (one week)",
        ));
    }
    Ok(value)
}

#[derive(Deserialize)]
pub struct ReminderSettingInput {
    pub channel: Channel,
    pub lead_minutes: i32,
}

pub struct NewReminderSetting {
    pub channel: Channel,
    pub lead_minutes: i32,
}

impl ReminderSettingInput {
    pub fn validate(self) -> AppResult<NewReminderSetting> {
        Ok(NewReminderSetting {
            channel: self.channel,
            lead_minutes: lead_minutes(self.lead_minutes)?,
        })
    }
}

#[derive(Deserialize)]
pub struct UpdateReminderSettingRequest {
    pub is_active: bool,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct ReminderSettingResponse {
    pub id: Uuid,
    pub channel: String,
    pub lead_minutes: i32,
    pub is_active: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn input(v: serde_json::Value) -> AppResult<NewReminderSetting> {
        serde_json::from_value::<ReminderSettingInput>(v)
            .unwrap()
            .validate()
    }

    #[test]
    fn lead_minutes_bounds() {
        assert!(input(json!({"channel": "sms", "lead_minutes": 0})).is_err());
        assert!(input(json!({"channel": "sms", "lead_minutes": 10081})).is_err());
        assert!(input(json!({"channel": "sms", "lead_minutes": 1440})).is_ok());
    }
}
