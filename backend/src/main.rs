mod common;
mod config;
mod modules;
mod state;

#[cfg(test)]
mod route_tests;
#[cfg(test)]
mod ws_tests;

use anyhow::Context;
use clap::{Parser, Subcommand};
use sqlx::postgres::PgPoolOptions;
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;

use crate::{config::Config, state::AppState};

/// doctr8 practice management API.
#[derive(Parser)]
#[command(name = "doctr8-api", version, about = "doctr8 practice management API")]
struct Cli {
    #[command(subcommand)]
    command: Option<Command>,
}

#[derive(Subcommand)]
enum Command {
    /// Apply pending migrations from ./migrations, as the schema owner
    /// (MIGRATION_DATABASE_URL), never as the runtime role.
    Migrate,
    /// Dev-only: create a throwaway owner, practice and sample patients to
    /// sign in with locally. Refuses anywhere APP_ENV isn't "development".
    /// Override the owner/practice with SEED_EMAIL, SEED_PASSWORD,
    /// SEED_PRACTICE and SEED_SLUG.
    Seed {
        /// How many sample patients (each on their own file) to create.
        #[arg(long, default_value_t = 3)]
        patients: u32,
        /// Skip uploading a sample document (needs object storage running).
        #[arg(long)]
        no_documents: bool,
    },
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // Local development convenience: load backend/.env if present. Variables
    // already set in the environment always win.
    // Look in the working directory (and its parents) first, then fall back
    // to the crate's own backend/.env so running from the repo root works.
    if dotenvy::dotenv().is_err() {
        let _ = dotenvy::from_path(concat!(env!("CARGO_MANIFEST_DIR"), "/.env"));
    }

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,doctr8_api=debug".into()),
        )
        .init();

    match Cli::parse().command {
        Some(Command::Migrate) => return migrate().await,
        Some(Command::Seed { patients, no_documents }) => return seed(patients, !no_documents).await,
        None => {}
    }

    let config = Config::from_env()?;

    let role = config.database_role.clone();
    let pool = PgPoolOptions::new()
        .max_connections(config.db_max_connections)
        .after_connect(move |conn, _meta| {
            let role = role.clone();
            Box::pin(async move {
                if let Some(role) = role {
                    // Equivalent to SET ROLE, but parameterised.
                    sqlx::query("SELECT set_config('role', $1, false)").bind(role).execute(conn).await?;
                }
                Ok(())
            })
        })
        .connect(&config.database_url)
        .await
        .context("connecting to database")?;

    // Refuse to run with row-level security bypassed: tenant isolation
    // depends on it.
    let (user, bypasses): (String, bool) = sqlx::query_as(
        "SELECT current_user::text, rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user",
    )
    .fetch_one(&pool)
    .await?;
    if bypasses {
        anyhow::bail!(
            "the API is running as database role {user}, which bypasses row-level security; \
             set DATABASE_ROLE=doctr8_app (or connect as doctr8_app)"
        );
    }
    tracing::info!(role = %user, "database connected");

    // Fail fast if the Rust Permission enum and the permissions table disagree.
    common::permission::verify_catalogue(&pool).await?;

    // One LISTEN connection per process fans committed events out to sockets.
    let events = common::ws::EventBus::new();
    tokio::spawn(events.clone().listen(pool.clone()));

    let bind_addr = config.bind_addr.clone();
    // Spans record method + path only. Query strings and headers are never
    // logged: they can carry patient details or tokens.
    let trace = TraceLayer::new_for_http().make_span_with(|req: &axum::http::Request<_>| {
        tracing::info_span!("http", method = %req.method(), path = %req.uri().path())
    });
    let app = modules::router()
        .with_state(AppState::with_events(pool, config, events))
        .layer(trace);

    let listener = tokio::net::TcpListener::bind(&bind_addr)
        .await
        .with_context(|| format!("binding {bind_addr}"))?;
    tracing::info!(addr = %bind_addr, "doctr8 api listening");

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;
    Ok(())
}

/// Apply pending migrations from ./migrations (embedded at build time).
/// Tracks state in `_sqlx_migrations`, so it's interchangeable with
/// `sqlx migrate run`.
async fn migrate() -> anyhow::Result<()> {
    let url = std::env::var("MIGRATION_DATABASE_URL")
        .context("MIGRATION_DATABASE_URL must be set (a superuser, or a role with BYPASSRLS and CREATEROLE)")?;
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .connect(&url)
        .await
        .context("connecting as migration user")?;
    sqlx::migrate!("./migrations").run(&pool).await.context("applying migrations")?;
    tracing::info!("migrations up to date");
    Ok(())
}

/// Create a throwaway owner user, a practice, and a few sample patients so
/// there's something to click through on a fresh local database. Goes
/// through the real services (not raw SQL), so passwords are hashed,
/// permissions granted and audit entries recorded exactly as they would be
/// for a real signup.
///
/// Refuses unless APP_ENV=development: this must never run against a real
/// deployment.
async fn seed(patient_count: u32, with_document: bool) -> anyhow::Result<()> {
    if std::env::var("APP_ENV").as_deref() != Ok("development") {
        anyhow::bail!(
            "refusing to seed: set APP_ENV=development (this must never run against a real deployment)"
        );
    }

    let config = Config::from_env()?;
    let role = config.database_role.clone();
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .after_connect(move |conn, _meta| {
            let role = role.clone();
            Box::pin(async move {
                if let Some(role) = role {
                    sqlx::query("SELECT set_config('role', $1, false)").bind(role).execute(conn).await?;
                }
                Ok(())
            })
        })
        .connect(&config.database_url)
        .await
        .context("connecting to database")?;

    let email = std::env::var("SEED_EMAIL").unwrap_or_else(|_| "owner@doctr8.local".to_owned());
    let password = std::env::var("SEED_PASSWORD").unwrap_or_else(|_| "correct horse battery".to_owned());
    let practice = std::env::var("SEED_PRACTICE").unwrap_or_else(|_| "Demo Practice".to_owned());
    let slug = std::env::var("SEED_SLUG").unwrap_or_else(|_| "demo-practice".to_owned());

    let users = modules::access::users::service::UsersService::new(pool.clone());
    let tenants = modules::access::tenants::service::TenantsService::new(pool.clone());

    let user = users
        .register(modules::access::users::dto::RegisterRequest {
            email: email.clone(),
            full_name: "Demo Owner".to_owned(),
            password: password.clone(),
        })
        .await?;

    let actor = common::auth::AuthUser {
        user_id: user.id,
        session_id: uuid::Uuid::new_v4(),
        tenant_id: None,
        permissions: Default::default(),
    };
    let tenant = tenants
        .create(
            &actor,
            modules::access::tenants::dto::CreateTenantRequest {
                name: practice.clone(),
                slug: slug.clone(),
                pcns_number: None,
            },
        )
        .await?;

    println!("Seeded a dev user and practice:\n  email:    {email}\n  password: {password}\n  practice: {practice}");

    if patient_count > 0 {
        seed_patients(pool, &config, tenant.id, user.id, patient_count, with_document).await?;
    }
    Ok(())
}

const SAMPLE_PATIENTS: &[(&str, &str)] =
    &[("Thabo", "Nkosi"), ("Lerato", "Dlamini"), ("Naledi", "Mokoena"), ("Sipho", "Khumalo"), ("Zanele", "Mthembu")];

/// A fresh, private file per sample patient (works under any file mode),
/// and a sample document on the first one.
async fn seed_patients(
    pool: sqlx::PgPool,
    config: &Config,
    tenant_id: uuid::Uuid,
    user_id: uuid::Uuid,
    count: u32,
    with_document: bool,
) -> anyhow::Result<()> {
    let actor = common::auth::TenantUser {
        user_id,
        session_id: uuid::Uuid::new_v4(),
        tenant_id,
        permissions: common::permission::Permission::ALL.iter().copied().collect(),
    };
    let events = common::ws::EventBus::new();
    let patients = modules::people::patients::service::PatientsService::new(pool.clone(), events.clone());
    let documents =
        modules::people::documents::service::DocumentsService::new(pool, events, common::storage::ObjectStore::new(&config.s3));

    for (i, (first, last)) in SAMPLE_PATIENTS.iter().cycle().take(count as usize).enumerate() {
        let req = serde_json::from_value(serde_json::json!({
            "patients": [{ "person": { "new": { "first_name": first, "last_name": last } } }],
            "guarantor": { "patient": 0 },
        }))?;
        let file = patients.create_file(&actor, req).await?;
        println!("  patient: {first} {last} (file {})", file.account_no);

        if with_document && i == 0 {
            let upload = modules::people::documents::dto::DocumentUpload {
                doc_type: "id_document".to_owned(),
                note: Some("Seeded sample document".to_owned()),
                filename: Some("sample-id.pdf".to_owned()),
                bytes: b"%PDF-1.4\n%seeded sample document\n".to_vec(),
            };
            documents.upload(&actor, file.patients[0].person_id, upload).await?;
            println!("    + sample document uploaded");
        }
    }
    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut s) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
