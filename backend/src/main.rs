mod common;
mod config;
mod modules;
mod state;

#[cfg(test)]
mod route_tests;
#[cfg(test)]
mod ws_tests;

use anyhow::Context;
use chrono::{DateTime, Duration, Utc};
use clap::{Parser, Subcommand};
use rand::Rng;
use sqlx::postgres::PgPoolOptions;
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;
use uuid::Uuid;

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
    /// Dev-only: create a throwaway owner, practice, staff and sample
    /// patients to sign in with locally. Refuses anywhere APP_ENV isn't
    /// "development". Override the owner/practice with SEED_EMAIL,
    /// SEED_PASSWORD, SEED_PRACTICE and SEED_SLUG.
    Seed {
        /// How many sample patients (each on their own file) to create.
        #[arg(long, default_value_t = 3)]
        patients: u32,
        /// How many additional staff members (with roles) to create.
        #[arg(long, default_value_t = 0)]
        staff: u32,
        /// Spread created_at/updated_at over this many days of history.
        #[arg(long, default_value_t = 730)]
        days: u32,
        /// Skip uploading sample documents (needs object storage running).
        #[arg(long)]
        no_documents: bool,
        /// Skip backdating timestamps: everything is created "now".
        #[arg(long)]
        no_backdate: bool,
    },
    /// One-off data migration (POPIA — see docs/SECURITY-REVIEW.md): encrypt
    /// every persons.id_number still in plain text, after migration 0030
    /// has added the id_number_enc/_nonce/_hash columns and before
    /// migration 0031 drops the old plain-text column. Idempotent: only
    /// rows with no hash yet are touched, so it can be re-run safely.
    /// Needs MIGRATION_DATABASE_URL (bypasses RLS: this must see every
    /// tenant) and FIELD_ENCRYPTION_KEY.
    BackfillIdEncryption,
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

    // JSON so every deployed environment's logs are machine-parseable
    // (CloudWatch Logs Insights, etc.) without a separate log shipper
    // reformatting them. `request_id`/`tenant_id` come from the HTTP span
    // below and from common::auth::AuthUser; nothing here (or there) ever
    // logs a patient's name, ID number or email — see
    // tests/e2e/run.sh's "privacy" check and backend/src/common/jwt.rs's
    // Claims, which carry no patient data at all.
    tracing_subscriber::fmt()
        .json()
        .with_current_span(true)
        .with_span_list(false)
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,doctr8_api=debug".into()),
        )
        .init();

    match Cli::parse().command {
        Some(Command::Migrate) => return migrate().await,
        Some(Command::Seed {
            patients,
            staff,
            days,
            no_documents,
            no_backdate,
        }) => {
            return seed(patients, staff, days, !no_documents, !no_backdate).await;
        }
        Some(Command::BackfillIdEncryption) => return backfill_id_encryption().await,
        None => {}
    }

    let config = Config::from_env()?;

    // Kept alive for the rest of main(): dropping it flushes any
    // not-yet-sent events. No-op (None) when SENTRY_DSN isn't set, which is
    // the normal case locally and in CI. See common::error::log_internal for
    // what's actually ever sent to it.
    let _sentry_guard = config.sentry_dsn.as_deref().map(|dsn| {
        let mut options = sentry::ClientOptions::default();
        options.release = sentry::release_name!();
        options.environment = Some(
            std::env::var("APP_ENV")
                .unwrap_or_else(|_| "production".into())
                .into(),
        );
        sentry::init((dsn, options))
    });

    let role = config.database_role.clone();
    let pool = PgPoolOptions::new()
        .max_connections(config.db_max_connections)
        .after_connect(move |conn, _meta| {
            let role = role.clone();
            Box::pin(async move {
                if let Some(role) = role {
                    // Equivalent to SET ROLE, but parameterised.
                    sqlx::query("SELECT set_config('role', $1, false)")
                        .bind(role)
                        .execute(conn)
                        .await?;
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

    // Rolls up yesterday's dashboard numbers for every tenant once now (in
    // case the last run was missed) and again after every local midnight.
    tokio::spawn(modules::reporting::service::run_nightly_rollup_loop(
        pool.clone(),
    ));

    // Sends due appointment reminders for every tenant, checking every
    // minute. The provider is a logging stub for now (see
    // modules::booking::reminders::provider).
    tokio::spawn(
        modules::booking::reminders::service::run_reminder_dispatch_loop(
            pool.clone(),
            modules::booking::reminders::provider::LoggingReminderProvider,
            std::time::Duration::from_secs(config.reminder_dispatch_tick_secs),
        ),
    );

    // Flags patients past the practice's retention period for an owner to
    // review (never deletes anything itself). Checked daily by default.
    tokio::spawn(modules::compliance::retention::run_retention_review_loop(
        pool.clone(),
        std::time::Duration::from_secs(config.retention_review_tick_secs),
    ));

    let bind_addr = config.bind_addr.clone();
    // Spans record method, path and a fresh request id only. Query strings
    // and headers are never logged: they can carry patient details or
    // tokens. `tenant_id` starts empty and is filled in by
    // common::auth::AuthUser once a request authenticates, so every log
    // line for an authenticated request carries it without this layer
    // needing to know anything about auth.
    let trace = TraceLayer::new_for_http().make_span_with(|req: &axum::http::Request<_>| {
        tracing::info_span!(
            "http",
            method = %req.method(),
            path = %req.uri().path(),
            request_id = %Uuid::new_v4(),
            tenant_id = tracing::field::Empty,
        )
    });
    let app = common::security_headers::layers(
        modules::router().with_state(AppState::with_events(pool, config, events)),
    )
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
    let url = std::env::var("MIGRATION_DATABASE_URL").context(
        "MIGRATION_DATABASE_URL must be set (a superuser, or a role with BYPASSRLS and CREATEROLE)",
    )?;
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .connect(&url)
        .await
        .context("connecting as migration user")?;
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .context("applying migrations")?;
    tracing::info!("migrations up to date");
    Ok(())
}

/// See `Command::BackfillIdEncryption` and migrations 0030/0031.
async fn backfill_id_encryption() -> anyhow::Result<()> {
    let url = std::env::var("MIGRATION_DATABASE_URL").context(
        "MIGRATION_DATABASE_URL must be set (a superuser, or a role with BYPASSRLS): this must see every tenant's rows",
    )?;
    let key = common::field_crypto::FieldKey::from_base64(
        &std::env::var("FIELD_ENCRYPTION_KEY").context("FIELD_ENCRYPTION_KEY must be set")?,
    )?;
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .connect(&url)
        .await
        .context("connecting as migration user")?;

    let rows: Vec<(Uuid, String)> = sqlx::query_as(
        "SELECT id, id_number FROM persons WHERE id_number IS NOT NULL AND id_number_hash IS NULL",
    )
    .fetch_all(&pool)
    .await
    .context("reading persons still awaiting backfill")?;

    let total = rows.len();
    for (id, plaintext) in rows {
        let (ciphertext, nonce) = key.encrypt(&plaintext);
        let hash = key.keyed_hash(&plaintext);
        sqlx::query(
            "UPDATE persons SET id_number_enc = $2, id_number_nonce = $3, id_number_hash = $4 WHERE id = $1",
        )
        .bind(id)
        .bind(ciphertext)
        .bind(nonce)
        .bind(hash)
        .execute(&pool)
        .await
        .context("writing encrypted id_number")?;
    }
    tracing::info!(rows = total, "backfilled id_number encryption");
    Ok(())
}

/// Create a throwaway owner user, a practice, a pile of staff members and
/// sample patients so there's something real to click through (and page,
/// filter and search) on a fresh local database. Goes through the real
/// services (not raw SQL), so passwords are hashed, permissions granted and
/// audit entries recorded exactly as they would be for a real signup.
/// Afterwards, unless `backdate` is false, every row's created_at/updated_at
/// (and inactive_at/deleted_at/joined_at where they exist) is spread across
/// `history_days` of history, so the data doesn't look like it all landed in
/// the same second.
///
/// Refuses unless APP_ENV=development: this must never run against a real
/// deployment.
async fn seed(
    patient_count: u32,
    staff_count: u32,
    history_days: u32,
    with_document: bool,
    backdate: bool,
) -> anyhow::Result<()> {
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
                    sqlx::query("SELECT set_config('role', $1, false)")
                        .bind(role)
                        .execute(conn)
                        .await?;
                }
                Ok(())
            })
        })
        .connect(&config.database_url)
        .await
        .context("connecting to database")?;

    let email = std::env::var("SEED_EMAIL").unwrap_or_else(|_| "owner@doctr8.local".to_owned());
    let password =
        std::env::var("SEED_PASSWORD").unwrap_or_else(|_| "correct horse battery".to_owned());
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
        session_id: Uuid::new_v4(),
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

    println!(
        "Seeded a dev user and practice:\n  email:    {email}\n  password: {password}\n  practice: {practice}"
    );

    let now = Utc::now();
    let mut rng = rand::thread_rng();
    let mut bd = Backdater::default();
    let founding = backdated(&mut rng, now, history_days);
    bd.tenants.push((tenant.id, founding, now));
    bd.users.push((user.id, founding, now, None));

    if patient_count > 0 {
        println!("Seeding {patient_count} patients...");
        seed_patients(
            pool.clone(),
            &config,
            tenant.id,
            user.id,
            patient_count,
            with_document,
            now,
            history_days,
            &mut rng,
            &mut bd,
        )
        .await?;
    }
    if staff_count > 0 {
        println!("Seeding {staff_count} staff members...");
        seed_staff(
            pool,
            tenant.id,
            user.id,
            staff_count,
            &slug,
            &password,
            now,
            history_days,
            &mut rng,
            &mut bd,
        )
        .await?;
    }

    if backdate {
        println!("Backdating timestamps across {history_days} days of history...");
        apply_backdate(tenant.id, bd).await?;
    }

    println!("Done.");
    Ok(())
}

// Two name pools of coprime length (45 and 47): cycling both at different
// strides covers 45*47 = 2115 distinct combinations before any repeat, which
// comfortably covers a seed in the thousands. Beyond that, repeats happen —
// which is realistic; real populations have same-name people too.
const FIRST_NAMES: &[&str] = &[
    "Thabo",
    "Lerato",
    "Naledi",
    "Sipho",
    "Zanele",
    "Nomvula",
    "Palesa",
    "Thandiwe",
    "Boitumelo",
    "Karabo",
    "Lindiwe",
    "Nkosana",
    "Ayanda",
    "Kagiso",
    "Tshepo",
    "Refilwe",
    "Mpho",
    "Itumeleng",
    "Katlego",
    "Lesedi",
    "Tumi",
    "Bongani",
    "Nomsa",
    "Sibusiso",
    "Precious",
    "Vusi",
    "Zodwa",
    "Phumzile",
    "Nonhlanhla",
    "Siyabonga",
    "Thulani",
    "Nolwazi",
    "Andile",
    "Mandla",
    "Busisiwe",
    "Khanyisile",
    "Sindiswa",
    "Nokuthula",
    "Mbali",
    "Lungile",
    "Thabang",
    "Omphile",
    "Rethabile",
    "Keabetswe",
    "Amogelang",
];
const LAST_NAMES: &[&str] = &[
    "Nkosi",
    "Dlamini",
    "Mokoena",
    "Khumalo",
    "Mthembu",
    "Ndlovu",
    "Sithole",
    "Zulu",
    "Mahlangu",
    "Mabaso",
    "Cele",
    "Buthelezi",
    "Shabalala",
    "Mkhize",
    "Zungu",
    "Hlongwane",
    "Radebe",
    "Masondo",
    "Mnguni",
    "Gumede",
    "Mahlalela",
    "Mazibuko",
    "Qwabe",
    "Dube",
    "Majola",
    "Ngubane",
    "Khoza",
    "Tshabalala",
    "Sibiya",
    "Mahlobo",
    "Vilakazi",
    "Ntuli",
    "Mavuso",
    "Gumbi",
    "Jali",
    "Luthuli",
    "Mthiyane",
    "Nxumalo",
    "Moloi",
    "Sebake",
    "Modise",
    "Motaung",
    "Nthoba",
    "Mahlase",
    "Tau",
    "Pheko",
    "Setlhare",
];

fn sample_name(i: u32) -> (&'static str, &'static str) {
    let first = FIRST_NAMES[i as usize % FIRST_NAMES.len()];
    let last = LAST_NAMES[(i as usize * 17) % LAST_NAMES.len()];
    (first, last)
}

const DOC_SAMPLES: &[(&str, &str, &str)] = &[
    ("id_document", "sa-id.pdf", "Certified copy of ID"),
    (
        "proof_of_address",
        "proof-of-address.pdf",
        "Municipal account",
    ),
    (
        "medical_aid_card",
        "medical-aid-card.pdf",
        "Front and back of card",
    ),
    ("referral_letter", "referral.pdf", "GP referral"),
    ("report", "report.pdf", "Specialist report"),
    ("consent_form", "consent.pdf", "Signed consent form"),
];

/// A fresh, private file per sample patient (works under any file mode), a
/// sample document on some of them, and a few marked inactive.
#[allow(clippy::too_many_arguments)]
async fn seed_patients(
    pool: sqlx::PgPool,
    config: &Config,
    tenant_id: Uuid,
    user_id: Uuid,
    count: u32,
    with_document: bool,
    now: DateTime<Utc>,
    history_days: u32,
    rng: &mut impl Rng,
    bd: &mut Backdater,
) -> anyhow::Result<()> {
    use modules::people::{documents, patients};

    let actor = common::auth::TenantUser {
        user_id,
        session_id: Uuid::new_v4(),
        tenant_id,
        permissions: common::permission::Permission::ALL
            .iter()
            .copied()
            .collect(),
    };
    let events = common::ws::EventBus::new();
    let patients_svc = patients::service::PatientsService::new(
        pool.clone(),
        events.clone(),
        config.field_encryption_key.clone(),
    );
    let documents_svc = documents::service::DocumentsService::new(
        pool,
        events,
        common::storage::ObjectStore::new(&config.s3),
    );

    for i in 0..count {
        let (first, last) = sample_name(i);
        let req = serde_json::from_value(serde_json::json!({
            "patients": [{ "person": { "new": { "first_name": first, "last_name": last } } }],
            "guarantor": { "patient": 0 },
        }))?;
        let file = patients_svc.create_file(&actor, req).await?;
        let patient = &file.patients[0];

        let created_at = backdated(rng, now, history_days);
        let updated_at = touched_after(rng, created_at, now);
        bd.persons.push((patient.person_id, created_at, updated_at));
        bd.accounts.push((file.id, created_at, updated_at));

        // ~8% of patients have since moved away, passed on, or otherwise
        // stopped being seen.
        let inactive_at = if rng.gen_range(0..100) < 8 {
            let roll = rng.gen_range(0..100);
            if roll < 20 {
                let date_of_death = touched_after(rng, created_at, now).date_naive();
                patients_svc
                    .mark_deceased(
                        &actor,
                        patient.patient_id,
                        patients::dto::DeceasedRequest { date_of_death },
                    )
                    .await?;
            } else {
                let reason = if roll < 60 {
                    patients::dto::InactiveReason::Moved
                } else {
                    patients::dto::InactiveReason::Other
                };
                patients_svc
                    .set_status(
                        &actor,
                        patient.patient_id,
                        patients::dto::SetStatusRequest {
                            status: patients::dto::PatientStatus::Inactive,
                            reason: Some(reason),
                        },
                    )
                    .await?;
            }
            Some(touched_after(rng, created_at, now))
        } else {
            None
        };
        bd.patients
            .push((patient.patient_id, created_at, updated_at, inactive_at));

        // ~15% of patients have a document on file.
        if with_document && rng.gen_range(0..100) < 15 {
            let (doc_type, filename, note) = DOC_SAMPLES[rng.gen_range(0..DOC_SAMPLES.len())];
            let upload = documents::dto::DocumentUpload {
                doc_type: doc_type.to_owned(),
                note: Some(note.to_owned()),
                filename: Some(filename.to_owned()),
                bytes: b"%PDF-1.4\n%seeded sample document\n".to_vec(),
                encounter_id: None,
            };
            let doc = documents_svc
                .upload(&actor, patient.person_id, upload)
                .await?;
            let doc_created = touched_after(rng, created_at, now);
            // ~15% of those documents have since been removed again.
            let deleted_at =
                (rng.gen_range(0..100) < 15).then(|| touched_after(rng, doc_created, now));
            if deleted_at.is_some() {
                documents_svc.delete(&actor, doc.id).await?;
            }
            let doc_updated = deleted_at.unwrap_or_else(|| touched_after(rng, doc_created, now));
            bd.documents
                .push((doc.id, doc_created, doc_updated, deleted_at));
        }

        if (i + 1) % 100 == 0 || i + 1 == count {
            println!("  ...{} patients", i + 1);
        }
    }
    Ok(())
}

/// A handful of realistic practice roles, plus `count` staff members spread
/// across them with a realistic mix of membership statuses.
const ROLE_DEFS: &[(&str, &[&str])] = &[
    (
        "Reception",
        &[
            "patients.view",
            "patients.manage",
            "accounts.view",
            "documents.view",
        ],
    ),
    (
        "Billing clerk",
        &[
            "patients.view",
            "billing.view",
            "billing.manage",
            "payments.manage",
            "journals.manage",
        ],
    ),
    (
        "Clinician",
        &[
            "patients.view",
            "patients.manage",
            "documents.view",
            "documents.manage",
        ],
    ),
    (
        "Office manager",
        &[
            "practice.view",
            "members.view",
            "members.invite",
            "roles.view",
        ],
    ),
];

#[allow(clippy::too_many_arguments)]
async fn seed_staff(
    pool: sqlx::PgPool,
    tenant_id: Uuid,
    owner_id: Uuid,
    count: u32,
    slug: &str,
    password: &str,
    now: DateTime<Utc>,
    history_days: u32,
    rng: &mut impl Rng,
    bd: &mut Backdater,
) -> anyhow::Result<()> {
    use modules::access::{roles, users};

    let actor = common::auth::TenantUser {
        user_id: owner_id,
        session_id: Uuid::new_v4(),
        tenant_id,
        permissions: common::permission::Permission::ALL
            .iter()
            .copied()
            .collect(),
    };
    let roles_svc = roles::service::RolesService::new(pool.clone());
    let users_svc = users::service::UsersService::new(pool.clone());

    let mut role_ids = Vec::with_capacity(ROLE_DEFS.len());
    for (name, perms) in ROLE_DEFS {
        let role = roles_svc
            .create(
                &actor,
                roles::dto::CreateRoleRequest {
                    name: (*name).to_owned(),
                    description: None,
                    permissions: perms.iter().map(|p| (*p).to_owned()).collect(),
                },
            )
            .await?;
        let created_at = backdated(rng, now, history_days);
        bd.roles.push((role.id, created_at, created_at));
        role_ids.push(role.id);
    }

    for i in 0..count {
        // Offset clear of the patient name range so a run with both looks
        // less like everyone shares a name pool.
        let (first, last) = sample_name(i.wrapping_add(10_000));
        let user = users_svc
            .register(users::dto::RegisterRequest {
                email: format!("staff{i}.{slug}@doctr8.local"),
                full_name: format!("{first} {last}"),
                password: password.to_owned(),
            })
            .await?;

        let created_at = backdated(rng, now, history_days);
        let roll = rng.gen_range(0..100);
        let status = if roll < 80 {
            "active"
        } else if roll < 93 {
            "invited"
        } else if roll < 98 {
            "suspended"
        } else {
            "removed"
        };
        let joined_at = (status != "invited").then(|| touched_after(rng, created_at, now));
        let last_login_at = (status == "active" && rng.gen_bool(0.7))
            .then(|| touched_after(rng, joined_at.unwrap_or(created_at), now));

        let role_id = role_ids[rng.gen_range(0..role_ids.len())];
        let mut tx = common::db::begin(&pool, actor.scope()).await?;
        users::repository::insert_membership(&mut tx, tenant_id, user.id, status).await?;
        users::repository::add_member_role(&mut tx, tenant_id, user.id, role_id, owner_id).await?;
        tx.commit().await?;

        let updated_at = touched_after(rng, created_at, now);
        bd.users
            .push((user.id, created_at, updated_at, last_login_at));
        bd.memberships
            .push((user.id, created_at, updated_at, joined_at));
        bd.membership_roles.push((user.id, role_id, created_at));

        if (i + 1) % 100 == 0 || i + 1 == count {
            println!("  ...{} staff", i + 1);
        }
    }
    Ok(())
}

/// A moment somewhere in the last `window_days`, skewed toward more recent:
/// practices pick up members and patients faster as they grow, so the tail
/// further back should be thinner.
fn backdated(rng: &mut impl Rng, now: DateTime<Utc>, window_days: u32) -> DateTime<Utc> {
    let frac: f64 = rng.gen_range(0.0..1.0_f64).powf(1.8);
    let secs_ago = (frac * window_days as f64 * 86_400.0) as i64;
    now - Duration::seconds(secs_ago)
}

/// Some moment after `from`, never later than `now`: a later edit, status
/// change or login, within about two months of the original event.
fn touched_after(rng: &mut impl Rng, from: DateTime<Utc>, now: DateTime<Utc>) -> DateTime<Utc> {
    let max_days = (now - from).num_days().clamp(0, 60);
    if max_days == 0 {
        return from;
    }
    (from + Duration::days(rng.gen_range(0..=max_days))).min(now)
}

// id, created_at, updated_at
type Simple = (Uuid, DateTime<Utc>, DateTime<Utc>);
// id, created_at, updated_at, a 4th nullable timestamp (last_login_at /
// inactive_at / deleted_at / joined_at, depending on the table)
type WithNullable = (Uuid, DateTime<Utc>, DateTime<Utc>, Option<DateTime<Utc>>);

/// Collects the backdated timestamps produced while seeding, applied in one
/// pass at the end (see [`apply_backdate`]).
#[derive(Default)]
struct Backdater {
    tenants: Vec<Simple>,
    users: Vec<WithNullable>,
    persons: Vec<Simple>,
    accounts: Vec<Simple>,
    patients: Vec<WithNullable>,
    documents: Vec<WithNullable>,
    memberships: Vec<WithNullable>,
    membership_roles: Vec<(Uuid, Uuid, DateTime<Utc>)>, // user_id, role_id, assigned_at
    roles: Vec<Simple>,
}

/// Backdates every timestamp collected while seeding, in one connection as
/// the schema owner (MIGRATION_DATABASE_URL — the same superuser `migrate`
/// uses), since the runtime role's `touch_*` triggers would otherwise stamp
/// `updated_at` back to the real time on every UPDATE. Dev-only: the trigger
/// disable/enable brackets everything in one transaction, and `seed` itself
/// already refuses outside APP_ENV=development.
async fn apply_backdate(tenant_id: Uuid, bd: Backdater) -> anyhow::Result<()> {
    let url = std::env::var("MIGRATION_DATABASE_URL")
        .context("MIGRATION_DATABASE_URL must be set to backdate seed data (same superuser connection `migrate` uses)")?;
    let pool = PgPoolOptions::new()
        .max_connections(1)
        .connect(&url)
        .await
        .context("connecting as migration user")?;
    let mut tx = pool.begin().await?;

    const TOUCHED_TABLES: &[&str] = &[
        "tenants",
        "users",
        "persons",
        "accounts",
        "patients",
        "documents",
        "memberships",
        "roles",
    ];
    for table in TOUCHED_TABLES {
        sqlx::query(&format!("ALTER TABLE {table} DISABLE TRIGGER USER"))
            .execute(&mut *tx)
            .await?;
    }

    if !bd.tenants.is_empty() {
        let (mut ids, mut created, mut updated) = (vec![], vec![], vec![]);
        for (id, c, u) in bd.tenants {
            ids.push(id);
            created.push(c);
            updated.push(u);
        }
        sqlx::query(
            "UPDATE tenants AS t SET created_at = d.created_at, updated_at = d.updated_at
             FROM UNNEST($1::uuid[], $2::timestamptz[], $3::timestamptz[]) AS d(id, created_at, updated_at)
             WHERE t.id = d.id",
        )
        .bind(ids)
        .bind(created)
        .bind(updated)
        .execute(&mut *tx)
        .await?;
    }

    if !bd.roles.is_empty() {
        let (mut ids, mut created, mut updated) = (vec![], vec![], vec![]);
        for (id, c, u) in bd.roles {
            ids.push(id);
            created.push(c);
            updated.push(u);
        }
        sqlx::query(
            "UPDATE roles AS t SET created_at = d.created_at, updated_at = d.updated_at
             FROM UNNEST($1::uuid[], $2::timestamptz[], $3::timestamptz[]) AS d(id, created_at, updated_at)
             WHERE t.id = d.id",
        )
        .bind(ids)
        .bind(created)
        .bind(updated)
        .execute(&mut *tx)
        .await?;
    }

    if !bd.persons.is_empty() {
        let (mut ids, mut created, mut updated) = (vec![], vec![], vec![]);
        for (id, c, u) in bd.persons {
            ids.push(id);
            created.push(c);
            updated.push(u);
        }
        sqlx::query(
            "UPDATE persons AS t SET created_at = d.created_at, updated_at = d.updated_at
             FROM UNNEST($1::uuid[], $2::timestamptz[], $3::timestamptz[]) AS d(id, created_at, updated_at)
             WHERE t.id = d.id",
        )
        .bind(ids)
        .bind(created)
        .bind(updated)
        .execute(&mut *tx)
        .await?;
    }

    if !bd.accounts.is_empty() {
        let (mut ids, mut created, mut updated) = (vec![], vec![], vec![]);
        for (id, c, u) in bd.accounts {
            ids.push(id);
            created.push(c);
            updated.push(u);
        }
        sqlx::query(
            "UPDATE accounts AS t SET created_at = d.created_at, updated_at = d.updated_at
             FROM UNNEST($1::uuid[], $2::timestamptz[], $3::timestamptz[]) AS d(id, created_at, updated_at)
             WHERE t.id = d.id",
        )
        .bind(ids)
        .bind(created)
        .bind(updated)
        .execute(&mut *tx)
        .await?;
    }

    if !bd.patients.is_empty() {
        let (mut ids, mut created, mut updated, mut inactive) = (vec![], vec![], vec![], vec![]);
        for (id, c, u, ia) in bd.patients {
            ids.push(id);
            created.push(c);
            updated.push(u);
            inactive.push(ia);
        }
        sqlx::query(
            "UPDATE patients AS t SET created_at = d.created_at, updated_at = d.updated_at, inactive_at = d.inactive_at
             FROM UNNEST($1::uuid[], $2::timestamptz[], $3::timestamptz[], $4::timestamptz[]) AS d(id, created_at, updated_at, inactive_at)
             WHERE t.id = d.id",
        )
        .bind(ids)
        .bind(created)
        .bind(updated)
        .bind(inactive)
        .execute(&mut *tx)
        .await?;
    }

    if !bd.documents.is_empty() {
        let (mut ids, mut created, mut updated, mut deleted) = (vec![], vec![], vec![], vec![]);
        for (id, c, u, da) in bd.documents {
            ids.push(id);
            created.push(c);
            updated.push(u);
            deleted.push(da);
        }
        sqlx::query(
            "UPDATE documents AS t SET created_at = d.created_at, updated_at = d.updated_at, deleted_at = d.deleted_at
             FROM UNNEST($1::uuid[], $2::timestamptz[], $3::timestamptz[], $4::timestamptz[]) AS d(id, created_at, updated_at, deleted_at)
             WHERE t.id = d.id",
        )
        .bind(ids)
        .bind(created)
        .bind(updated)
        .bind(deleted)
        .execute(&mut *tx)
        .await?;
    }

    if !bd.users.is_empty() {
        let (mut ids, mut created, mut updated, mut last_login) = (vec![], vec![], vec![], vec![]);
        for (id, c, u, ll) in bd.users {
            ids.push(id);
            created.push(c);
            updated.push(u);
            last_login.push(ll);
        }
        sqlx::query(
            "UPDATE users AS t SET created_at = d.created_at, updated_at = d.updated_at, last_login_at = d.last_login_at
             FROM UNNEST($1::uuid[], $2::timestamptz[], $3::timestamptz[], $4::timestamptz[]) AS d(id, created_at, updated_at, last_login_at)
             WHERE t.id = d.id",
        )
        .bind(ids)
        .bind(created)
        .bind(updated)
        .bind(last_login)
        .execute(&mut *tx)
        .await?;
    }

    if !bd.memberships.is_empty() {
        let (mut uids, mut created, mut updated, mut joined) = (vec![], vec![], vec![], vec![]);
        for (uid, c, u, j) in bd.memberships {
            uids.push(uid);
            created.push(c);
            updated.push(u);
            joined.push(j);
        }
        sqlx::query(
            "UPDATE memberships AS m SET created_at = d.created_at, updated_at = d.updated_at, joined_at = d.joined_at
             FROM UNNEST($2::uuid[], $3::timestamptz[], $4::timestamptz[], $5::timestamptz[]) AS d(user_id, created_at, updated_at, joined_at)
             WHERE m.tenant_id = $1 AND m.user_id = d.user_id",
        )
        .bind(tenant_id)
        .bind(uids)
        .bind(created)
        .bind(updated)
        .bind(joined)
        .execute(&mut *tx)
        .await?;
    }

    if !bd.membership_roles.is_empty() {
        let (mut uids, mut rids, mut assigned) = (vec![], vec![], vec![]);
        for (uid, rid, a) in bd.membership_roles {
            uids.push(uid);
            rids.push(rid);
            assigned.push(a);
        }
        sqlx::query(
            "UPDATE membership_roles AS mr SET assigned_at = d.assigned_at
             FROM UNNEST($2::uuid[], $3::uuid[], $4::timestamptz[]) AS d(user_id, role_id, assigned_at)
             WHERE mr.tenant_id = $1 AND mr.user_id = d.user_id AND mr.role_id = d.role_id",
        )
        .bind(tenant_id)
        .bind(uids)
        .bind(rids)
        .bind(assigned)
        .execute(&mut *tx)
        .await?;
    }

    for table in TOUCHED_TABLES {
        sqlx::query(&format!("ALTER TABLE {table} ENABLE TRIGGER USER"))
            .execute(&mut *tx)
            .await?;
    }

    tx.commit().await?;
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
