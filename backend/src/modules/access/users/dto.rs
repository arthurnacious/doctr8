use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{
    error::{AppError, AppResult},
    password, validation,
};

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct UserResponse {
    pub id: Uuid,
    pub email: String,
    pub full_name: String,
    pub email_verified_at: Option<DateTime<Utc>>,
    /// A personal preference for faster, keyboard-driven navigation. Not a
    /// role: it never changes what the user is permitted to do.
    pub power_mode: bool,
    /// Light, dark or system (follow the OS setting). Not a role.
    pub theme_preference: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
pub struct SetPowerModeRequest {
    pub enabled: bool,
}

#[derive(Debug, Deserialize)]
pub struct SetThemePreferenceRequest {
    pub theme: String,
}

impl SetThemePreferenceRequest {
    pub fn validate(self) -> AppResult<String> {
        match self.theme.as_str() {
            "light" | "dark" | "system" => Ok(self.theme),
            _ => Err(AppError::validation(
                "theme must be \"light\", \"dark\" or \"system\"",
            )),
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct RegisterRequest {
    pub email: String,
    pub full_name: String,
    pub password: String,
}

pub struct NewUser {
    pub email: String,
    pub full_name: String,
    pub password: String,
}

impl RegisterRequest {
    pub fn validate(self) -> AppResult<NewUser> {
        let len = self.password.chars().count();
        if !(password::MIN_LENGTH..=password::MAX_LENGTH).contains(&len) {
            return Err(AppError::validation(format!(
                "password must be {}-{} characters",
                password::MIN_LENGTH,
                password::MAX_LENGTH
            )));
        }
        Ok(NewUser {
            email: validation::email(&self.email)?,
            full_name: validation::text("full_name", &self.full_name, 200)?,
            password: self.password,
        })
    }
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
pub struct RoleRef {
    pub id: Uuid,
    pub name: String,
}

#[derive(Debug, Serialize)]
pub struct MemberResponse {
    pub user_id: Uuid,
    pub email: String,
    pub full_name: String,
    pub status: String,
    pub joined_at: Option<DateTime<Utc>>,
    pub roles: Vec<RoleRef>,
}

#[derive(Debug, Deserialize)]
pub struct SetMemberRolesRequest {
    /// The complete set of roles the member should have (replaces existing).
    pub role_ids: Vec<Uuid>,
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn register(password: &str) -> AppResult<NewUser> {
        serde_json::from_value::<RegisterRequest>(json!({
            "email": " Thabo@Example.CO.ZA ", "full_name": " Thabo M ", "password": password
        }))
        .unwrap()
        .validate()
    }

    #[test]
    fn normalises_email_and_name() {
        let u = register("correct horse battery").unwrap();
        assert_eq!(u.email, "thabo@example.co.za");
        assert_eq!(u.full_name, "Thabo M");
    }

    #[test]
    fn password_length_bounds_count_characters() {
        assert!(register(&"a".repeat(11)).is_err());
        assert!(register(&"a".repeat(12)).is_ok());
        assert!(register(&"a".repeat(256)).is_ok());
        assert!(register(&"a".repeat(257)).is_err());
        assert!(register(&"é".repeat(12)).is_ok(), "12 characters, 24 bytes");
    }

    #[test]
    fn password_is_not_trimmed() {
        assert_eq!(
            register("  spaces matter  ").unwrap().password,
            "  spaces matter  "
        );
    }

    #[test]
    fn error_never_echoes_password() {
        let msg = register("hunter2").err().unwrap().to_string();
        assert!(!msg.contains("hunter2"));
    }

    #[test]
    fn theme_preference_accepts_only_known_values() {
        assert_eq!(
            SetThemePreferenceRequest {
                theme: "light".into()
            }
            .validate()
            .unwrap(),
            "light"
        );
        assert_eq!(
            SetThemePreferenceRequest {
                theme: "dark".into()
            }
            .validate()
            .unwrap(),
            "dark"
        );
        assert_eq!(
            SetThemePreferenceRequest {
                theme: "system".into()
            }
            .validate()
            .unwrap(),
            "system"
        );
        assert!(
            SetThemePreferenceRequest {
                theme: "rainbow".into()
            }
            .validate()
            .is_err()
        );
    }

    #[test]
    fn rejects_bad_email_or_blank_name() {
        let bad = |email: &str, name: &str| {
            serde_json::from_value::<RegisterRequest>(
                json!({"email": email, "full_name": name, "password": "correct horse battery"}),
            )
            .unwrap()
            .validate()
            .is_err()
        };
        assert!(bad("nope", "A"));
        assert!(bad("a@b.co", "  "));
    }
}
