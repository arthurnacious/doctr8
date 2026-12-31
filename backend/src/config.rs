use anyhow::{Context, bail};

use crate::common::field_crypto::FieldKey;

/// Runtime configuration, read from environment variables.
/// Deliberately not `Debug`: it holds the JWT secret.
#[derive(Clone)]
pub struct Config {
    pub bind_addr: String,
    pub database_url: String,
    /// Role to switch to on every connection (`SET ROLE`). Lets the API log
    /// in with a superuser's credentials while still running as the
    /// RLS-enforced `doctr8_app`. Leave unset when logging in as doctr8_app.
    pub database_role: Option<String>,
    pub db_max_connections: u32,
    pub jwt_secret: String,
    /// Set only while rotating JWT_SECRET: the key it's replacing. Tokens
    /// signed with it still verify until they expire, so a rotation never
    /// signs everyone out. Drop it once ACCESS_TOKEN_TTL_SECS has passed
    /// since the rotation deployed.
    pub jwt_secret_previous: Option<String>,
    pub jwt_issuer: String,
    pub access_token_ttl_secs: i64,
    pub refresh_token_ttl_secs: i64,
    /// Absolute session lifetime; refreshing never extends past this.
    pub session_ttl_secs: i64,
    /// `Secure` flag on the refresh cookie. Only disable for local HTTP dev.
    pub cookie_secure: bool,
    /// Object storage for patient documents (an S3-compatible endpoint;
    /// MinIO locally). Defaults match `docker-compose.yml`'s dev MinIO.
    pub s3: S3Config,
    /// How often the reminder dispatch loop checks for due reminders.
    /// Shortened in the e2e harness so a scheduled reminder doesn't need a
    /// real minute to be sent.
    pub reminder_dispatch_tick_secs: u64,
    /// Sentry project DSN. Unset locally and in CI (no error tracking);
    /// set in staging/production via Secrets Manager. See
    /// common::error::log_internal for what is (and isn't) ever sent —
    /// the same scrubbed fields that already go to the structured logs,
    /// never a raw patient-bearing error message.
    pub sentry_dsn: Option<String>,
    /// Failed sign-in attempts allowed for one (IP, email) pair before it's
    /// locked out until the window passes. See `common::rate_limit`.
    pub login_rate_limit_max_failures: u32,
    pub login_rate_limit_window_secs: u64,
    /// Encrypts ID/passport numbers at rest (AES-256-GCM) and derives the
    /// keyed hash they're searched and deduplicated by. Base64 of 32 raw
    /// bytes — generate with `openssl rand -base64 32`. Rotating this key
    /// requires re-encrypting every existing value first (there is no
    /// "previous key" fallback like `JWT_SECRET_PREVIOUS`, since unlike a
    /// token this data doesn't expire on its own).
    pub field_encryption_key: FieldKey,
    /// How often the retention review job scans for records past the
    /// practice's retention period. Shortened in the e2e harness.
    pub retention_review_tick_secs: u64,
}

#[derive(Clone)]
pub struct S3Config {
    pub endpoint: String,
    pub region: String,
    pub bucket: String,
    pub access_key: String,
    pub secret_key: String,
    /// MinIO (and most self-hosted S3-compatible stores) need path-style
    /// addressing: `endpoint/bucket/key` instead of `bucket.endpoint/key`.
    pub force_path_style: bool,
    /// How long a download link stays valid.
    pub download_ttl_secs: u64,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        Self::from_lookup(|key| std::env::var(key).ok())
    }

    /// Build from any key → value source (the environment in production, a
    /// map in tests).
    pub fn from_lookup(get: impl Fn(&str) -> Option<String>) -> anyhow::Result<Self> {
        let required = |key: &str| get(key).with_context(|| format!("{key} must be set"));
        let optional = |key: &str, default: &str| get(key).unwrap_or_else(|| default.to_owned());

        let jwt_secret = required("JWT_SECRET")?;
        if jwt_secret.len() < 32 {
            bail!("JWT_SECRET must be at least 32 bytes");
        }
        let jwt_secret_previous = get("JWT_SECRET_PREVIOUS").filter(|s| !s.trim().is_empty());
        if let Some(previous) = &jwt_secret_previous
            && previous.len() < 32
        {
            bail!("JWT_SECRET_PREVIOUS must be at least 32 bytes");
        }

        let config = Self {
            bind_addr: optional("BIND_ADDR", "0.0.0.0:3000"),
            database_url: required("DATABASE_URL")?,
            database_role: get("DATABASE_ROLE").filter(|r| !r.trim().is_empty()),
            db_max_connections: parse(&get, "DB_MAX_CONNECTIONS", 10)?,
            jwt_secret,
            jwt_secret_previous,
            jwt_issuer: optional("JWT_ISSUER", "doctr8"),
            access_token_ttl_secs: parse(&get, "ACCESS_TOKEN_TTL_SECS", 600)?,
            refresh_token_ttl_secs: parse(&get, "REFRESH_TOKEN_TTL_SECS", 14 * 24 * 3600)?,
            session_ttl_secs: parse(&get, "SESSION_TTL_SECS", 30 * 24 * 3600)?,
            cookie_secure: parse(&get, "COOKIE_SECURE", true)?,
            s3: S3Config {
                endpoint: optional("S3_ENDPOINT", "http://127.0.0.1:9000"),
                region: optional("S3_REGION", "us-east-1"),
                bucket: optional("S3_BUCKET", "doctr8-documents"),
                access_key: optional("S3_ACCESS_KEY", "minioadmin"),
                secret_key: optional("S3_SECRET_KEY", "minioadmin"),
                force_path_style: parse(&get, "S3_FORCE_PATH_STYLE", true)?,
                download_ttl_secs: parse(&get, "S3_DOWNLOAD_TTL_SECS", 300)?,
            },
            reminder_dispatch_tick_secs: parse(&get, "REMINDER_DISPATCH_TICK_SECS", 60)?,
            sentry_dsn: get("SENTRY_DSN").filter(|s| !s.trim().is_empty()),
            login_rate_limit_max_failures: parse(&get, "LOGIN_RATE_LIMIT_MAX_FAILURES", 10)?,
            login_rate_limit_window_secs: parse(&get, "LOGIN_RATE_LIMIT_WINDOW_SECS", 900)?,
            field_encryption_key: FieldKey::from_base64(&required("FIELD_ENCRYPTION_KEY")?)
                .context("FIELD_ENCRYPTION_KEY")?,
            retention_review_tick_secs: parse(&get, "RETENTION_REVIEW_TICK_SECS", 86_400)?,
        };
        if config.access_token_ttl_secs <= 0
            || config.refresh_token_ttl_secs <= 0
            || config.session_ttl_secs <= 0
        {
            bail!("token and session lifetimes must be positive");
        }
        Ok(config)
    }
}

fn parse<T>(get: &impl Fn(&str) -> Option<String>, key: &str, default: T) -> anyhow::Result<T>
where
    T: std::str::FromStr,
    T::Err: std::fmt::Display,
{
    match get(key) {
        Some(v) => v
            .parse()
            .map_err(|e| anyhow::anyhow!("{key} is invalid: {e}")),
        None => Ok(default),
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    fn lookup(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        move |k| map.get(k).cloned()
    }

    const BASE: &[(&str, &str)] = &[
        ("DATABASE_URL", "postgres://localhost/doctr8"),
        ("JWT_SECRET", "0123456789abcdef0123456789abcdef"),
        (
            "FIELD_ENCRYPTION_KEY",
            "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=",
        ),
    ];

    fn with(extra: &[(&str, &str)]) -> anyhow::Result<Config> {
        let mut pairs = BASE.to_vec();
        pairs.extend_from_slice(extra);
        Config::from_lookup(lookup(&pairs))
    }

    #[test]
    fn defaults() {
        let c = with(&[]).unwrap();
        assert_eq!(c.bind_addr, "0.0.0.0:3000");
        assert_eq!(c.db_max_connections, 10);
        assert_eq!(c.jwt_issuer, "doctr8");
        assert_eq!(c.access_token_ttl_secs, 600);
        assert_eq!(c.refresh_token_ttl_secs, 14 * 24 * 3600);
        assert_eq!(c.session_ttl_secs, 30 * 24 * 3600);
        assert!(
            c.cookie_secure,
            "cookies must be Secure unless explicitly disabled"
        );
        assert_eq!(c.database_role, None);
        assert_eq!(c.s3.endpoint, "http://127.0.0.1:9000");
        assert_eq!(c.s3.bucket, "doctr8-documents");
        assert!(c.s3.force_path_style);
        assert_eq!(c.s3.download_ttl_secs, 300);
    }

    #[test]
    fn s3_overrides() {
        let c = with(&[
            ("S3_ENDPOINT", "http://minio.internal:9000"),
            ("S3_BUCKET", "docs"),
            ("S3_FORCE_PATH_STYLE", "false"),
        ])
        .unwrap();
        assert_eq!(c.s3.endpoint, "http://minio.internal:9000");
        assert_eq!(c.s3.bucket, "docs");
        assert!(!c.s3.force_path_style);
    }

    #[test]
    fn overrides() {
        let c = with(&[
            ("BIND_ADDR", "127.0.0.1:9"),
            ("ACCESS_TOKEN_TTL_SECS", "60"),
            ("COOKIE_SECURE", "false"),
        ])
        .unwrap();
        assert_eq!(c.bind_addr, "127.0.0.1:9");
        assert_eq!(c.access_token_ttl_secs, 60);
        assert!(!c.cookie_secure);
    }

    #[test]
    fn database_role() {
        assert_eq!(
            with(&[("DATABASE_ROLE", "doctr8_app")])
                .unwrap()
                .database_role
                .as_deref(),
            Some("doctr8_app")
        );
        assert_eq!(
            with(&[("DATABASE_ROLE", "  ")]).unwrap().database_role,
            None,
            "blank means unset"
        );
    }

    #[test]
    fn requires_secret_and_database() {
        let err = Config::from_lookup(lookup(&[("DATABASE_URL", "x")]))
            .err()
            .unwrap();
        assert!(err.to_string().contains("JWT_SECRET"));
        let err = Config::from_lookup(lookup(&[("JWT_SECRET", BASE[1].1)]))
            .err()
            .unwrap();
        assert!(err.to_string().contains("DATABASE_URL"));
    }

    #[test]
    fn rejects_short_secret() {
        let err = Config::from_lookup(lookup(&[("DATABASE_URL", "x"), ("JWT_SECRET", "short")]))
            .err()
            .unwrap();
        assert!(err.to_string().contains("32 bytes"));
    }

    #[test]
    fn jwt_secret_previous_is_optional_but_validated_when_present() {
        assert_eq!(with(&[]).unwrap().jwt_secret_previous, None);
        assert_eq!(
            with(&[("JWT_SECRET_PREVIOUS", "  ")])
                .unwrap()
                .jwt_secret_previous,
            None,
            "blank means unset"
        );
        assert_eq!(
            with(&[("JWT_SECRET_PREVIOUS", "0123456789abcdef0123456789abcdef")])
                .unwrap()
                .jwt_secret_previous
                .as_deref(),
            Some("0123456789abcdef0123456789abcdef")
        );
        let err = with(&[("JWT_SECRET_PREVIOUS", "short")]).err().unwrap();
        assert!(err.to_string().contains("JWT_SECRET_PREVIOUS"));
    }

    #[test]
    fn sentry_dsn_is_optional() {
        assert_eq!(with(&[]).unwrap().sentry_dsn, None);
        assert_eq!(
            with(&[("SENTRY_DSN", "  ")]).unwrap().sentry_dsn,
            None,
            "blank means unset"
        );
        assert_eq!(
            with(&[("SENTRY_DSN", "https://key@sentry.example/1")])
                .unwrap()
                .sentry_dsn
                .as_deref(),
            Some("https://key@sentry.example/1")
        );
    }

    #[test]
    fn rejects_unparseable_and_non_positive_values() {
        assert!(with(&[("DB_MAX_CONNECTIONS", "lots")]).is_err());
        assert!(with(&[("COOKIE_SECURE", "yes please")]).is_err());
        assert!(with(&[("ACCESS_TOKEN_TTL_SECS", "0")]).is_err());
        assert!(with(&[("SESSION_TTL_SECS", "-5")]).is_err());
    }
}
