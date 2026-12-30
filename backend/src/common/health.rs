//! Liveness and readiness, for container orchestrators and load balancer
//! health checks. Neither route requires auth: they carry no tenant or
//! patient data, only pass/fail status.
use axum::{Json, Router, extract::State, http::StatusCode, response::IntoResponse, routing::get};
use serde::Serialize;
use sqlx::PgPool;

/// The same migrations embedded by `main.rs`'s `migrate` command, read again
/// here so readiness can compare "embedded in this binary" against "applied
/// to this database" without needing a second connection role.
static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

pub fn router() -> Router<crate::state::AppState> {
    Router::new()
        .route("/health", get(health))
        .route("/ready", get(ready))
}

/// Liveness: the process is up and serving HTTP. No dependency checks, so a
/// slow database never makes the orchestrator kill a healthy process.
async fn health() -> &'static str {
    "ok"
}

#[derive(Serialize)]
struct ReadyBody {
    status: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<String>,
}

fn not_ready(status: &'static str, detail: impl Into<String>) -> (StatusCode, Json<ReadyBody>) {
    (
        StatusCode::SERVICE_UNAVAILABLE,
        Json(ReadyBody {
            status,
            detail: Some(detail.into()),
        }),
    )
}

/// Readiness: can this instance actually serve traffic right now? Checked by
/// the load balancer target group and by deploy scripts waiting for a
/// migration to finish rolling out. Failure detail is deliberately generic
/// (no raw database error text): this endpoint has no auth gate and a raw
/// `sqlx::Error` can echo connection details.
async fn ready(State(pool): State<PgPool>) -> impl IntoResponse {
    if let Err(e) = sqlx::query("SELECT 1").execute(&pool).await {
        tracing::warn!(error = %e, "readiness check: database unreachable");
        return not_ready("database unreachable", "could not query the database");
    }

    let applied: Result<i64, _> =
        sqlx::query_scalar("SELECT count(*) FROM _sqlx_migrations WHERE success")
            .fetch_one(&pool)
            .await;
    let applied = match applied {
        Ok(n) => n,
        Err(e) => {
            tracing::warn!(error = %e, "readiness check: migrations table unreadable");
            return not_ready("migrations unknown", "could not read migration history");
        }
    };
    let expected = MIGRATOR.migrations.len() as i64;
    if applied < expected {
        return not_ready(
            "migrations pending",
            format!("{applied} of {expected} migrations applied"),
        );
    }

    (
        StatusCode::OK,
        Json(ReadyBody {
            status: "ready",
            detail: None,
        }),
    )
}
