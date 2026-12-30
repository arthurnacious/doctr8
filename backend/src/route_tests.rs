//! Route-level guard matrix: every endpoint, through the real router, with
//! a database that can't be reached. Guards run before any handler touches
//! the database, so 401/403 decisions are fully testable here.
//!
//! For each permission-guarded route we check:
//!   * no token                         → 401
//!   * valid token, no practice chosen  → 403
//!   * every permission EXCEPT the one  → 403
//!   * ONLY the required permission     → passes the guard (anything but 401/403)

use std::time::Duration;

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Method, Request, StatusCode, header},
};
use sqlx::postgres::PgPoolOptions;
use tower::ServiceExt;
use uuid::Uuid;

use crate::{
    common::{
        permission::Permission,
        test_support::{TENANT, config, token},
    },
    modules,
    state::AppState,
};

#[derive(Clone, Copy, Debug)]
enum Guard {
    /// Any valid access token.
    Authenticated,
    /// Valid token with a practice selected.
    InPractice,
    Requires(Permission),
}

const ID: &str = "00000000-0000-0000-0000-000000000042";

fn routes() -> Vec<(Method, String, Guard)> {
    use Guard::*;
    use Permission as P;
    let r = |m: Method, p: &str, g: Guard| (m, p.replace("{id}", ID), g);
    vec![
        r(Method::GET, "/users/me", Authenticated),
        r(Method::GET, "/tenants", Authenticated),
        r(Method::POST, "/tenants", Authenticated),
        r(Method::GET, "/tenants/current", Requires(P::PracticeView)),
        r(
            Method::PATCH,
            "/tenants/current",
            Requires(P::PracticeManage),
        ),
        r(Method::GET, "/members", Requires(P::MembersView)),
        r(Method::PUT, "/members/{id}/roles", Requires(P::RolesAssign)),
        r(Method::GET, "/permissions", Requires(P::RolesView)),
        r(Method::GET, "/roles", Requires(P::RolesView)),
        r(Method::POST, "/roles", Requires(P::RolesManage)),
        r(Method::GET, "/roles/{id}", Requires(P::RolesView)),
        r(Method::PATCH, "/roles/{id}", Requires(P::RolesManage)),
        r(Method::DELETE, "/roles/{id}", Requires(P::RolesManage)),
        r(
            Method::PUT,
            "/roles/{id}/permissions",
            Requires(P::RolesManage),
        ),
        r(Method::POST, "/persons", Requires(P::PatientsManage)),
        r(Method::POST, "/persons/search", Requires(P::PatientsView)),
        r(Method::GET, "/persons/{id}", Requires(P::PatientsView)),
        r(Method::PUT, "/persons/{id}", Requires(P::PatientsManage)),
        r(
            Method::GET,
            "/persons/{id}/files",
            Requires(P::PatientsView),
        ),
        r(Method::GET, "/persons/duplicates", Requires(P::PeopleMerge)),
        r(Method::POST, "/persons/merge", Requires(P::PeopleMerge)),
        r(
            Method::POST,
            "/persons/{id}/documents",
            Requires(P::DocumentsManage),
        ),
        r(
            Method::GET,
            "/persons/{id}/documents",
            Requires(P::DocumentsView),
        ),
        r(
            Method::GET,
            "/documents/{id}/download",
            Requires(P::DocumentsView),
        ),
        r(
            Method::DELETE,
            "/documents/{id}",
            Requires(P::DocumentsManage),
        ),
        r(
            Method::GET,
            "/encounters/{id}/documents",
            Requires(P::DocumentsView),
        ),
        r(Method::GET, "/medical-schemes", InPractice),
        r(
            Method::POST,
            "/medical-aid-memberships",
            Requires(P::AccountsManage),
        ),
        r(
            Method::GET,
            "/medical-aid-memberships/{id}",
            Requires(P::AccountsView),
        ),
        r(
            Method::PATCH,
            "/medical-aid-memberships/{id}",
            Requires(P::AccountsManage),
        ),
        r(Method::GET, "/accounts/{id}", Requires(P::AccountsView)),
        r(Method::PATCH, "/accounts/{id}", Requires(P::AccountsManage)),
        r(
            Method::POST,
            "/accounts/{id}/patients",
            Requires(P::PatientsManage),
        ),
        r(Method::POST, "/patient-files", Requires(P::PatientsManage)),
        r(Method::GET, "/patients/{id}", Requires(P::PatientsView)),
        r(Method::PATCH, "/patients/{id}", Requires(P::PatientsManage)),
        r(Method::POST, "/patients/search", Requires(P::PatientsView)),
        r(
            Method::GET,
            "/patient-files/{id}",
            Requires(P::PatientsView),
        ),
        r(
            Method::GET,
            "/patient-files/settings",
            Requires(P::PatientsView),
        ),
        r(
            Method::PUT,
            "/patients/{id}/status",
            Requires(P::PatientsManage),
        ),
        r(
            Method::PUT,
            "/patients/{id}/move",
            Requires(P::PatientsManage),
        ),
        r(
            Method::PUT,
            "/patients/{id}/deceased",
            Requires(P::PatientsManage),
        ),
        r(
            Method::POST,
            "/persons/{id}/consent",
            Requires(P::ConsentManage),
        ),
        r(
            Method::GET,
            "/persons/{id}/consent",
            Requires(P::ConsentView),
        ),
        // coding reference
        r(Method::GET, "/coding/icd10", InPractice),
        r(Method::GET, "/coding/tariffs", InPractice),
        r(Method::GET, "/coding/nappi", InPractice),
        r(Method::GET, "/coding/modifiers", InPractice),
        // billing: providers
        r(Method::GET, "/providers", Requires(P::BillingView)),
        r(Method::POST, "/providers", Requires(P::ProvidersManage)),
        r(Method::GET, "/providers/{id}", Requires(P::BillingView)),
        r(Method::PUT, "/providers/{id}", Requires(P::ProvidersManage)),
        r(Method::GET, "/service-centres", Requires(P::BillingView)),
        r(
            Method::POST,
            "/service-centres",
            Requires(P::ProvidersManage),
        ),
        r(
            Method::PUT,
            "/service-centres/{id}",
            Requires(P::ProvidersManage),
        ),
        // billing: invoices and claims
        r(Method::POST, "/invoices", Requires(P::BillingManage)),
        r(Method::POST, "/invoices/search", Requires(P::BillingView)),
        r(Method::POST, "/invoice-drafts", Requires(P::BillingManage)),
        r(
            Method::GET,
            "/invoice-drafts/{id}",
            Requires(P::BillingView),
        ),
        r(
            Method::PUT,
            "/invoice-drafts/{id}",
            Requires(P::BillingManage),
        ),
        r(
            Method::DELETE,
            "/invoice-drafts/{id}",
            Requires(P::BillingManage),
        ),
        r(
            Method::POST,
            "/invoice-drafts/{id}/finalise",
            Requires(P::BillingManage),
        ),
        r(
            Method::GET,
            "/accounts/{id}/invoice-drafts",
            Requires(P::BillingView),
        ),
        r(
            Method::GET,
            "/accounts/{id}/billing-context",
            Requires(P::BillingView),
        ),
        r(Method::GET, "/invoices/{id}", Requires(P::BillingView)),
        r(
            Method::GET,
            "/accounts/{id}/invoices",
            Requires(P::BillingView),
        ),
        r(
            Method::POST,
            "/invoices/{id}/credit-notes",
            Requires(P::BillingManage),
        ),
        r(Method::GET, "/claims", Requires(P::BillingView)),
        r(Method::GET, "/claims/{id}", Requires(P::BillingView)),
        r(
            Method::POST,
            "/claims/{id}/validate",
            Requires(P::BillingManage),
        ),
        r(
            Method::POST,
            "/claims/{id}/submit",
            Requires(P::BillingManage),
        ),
        r(
            Method::POST,
            "/claims/{id}/resubmit",
            Requires(P::BillingManage),
        ),
        r(
            Method::POST,
            "/claims/{id}/reverse",
            Requires(P::BillingManage),
        ),
        // billing: money
        r(
            Method::GET,
            "/accounts/{id}/transactions",
            Requires(P::BillingView),
        ),
        r(
            Method::GET,
            "/accounts/{id}/balance",
            Requires(P::BillingView),
        ),
        r(Method::POST, "/payments", Requires(P::PaymentsManage)),
        r(Method::POST, "/refunds", Requires(P::PaymentsManage)),
        r(Method::POST, "/journals", Requires(P::JournalsManage)),
        r(
            Method::POST,
            "/liability-transfers",
            Requires(P::JournalsManage),
        ),
        r(Method::GET, "/transactions/{id}", Requires(P::BillingView)),
        r(
            Method::POST,
            "/transactions/{id}/reverse",
            Requires(P::JournalsManage),
        ),
        r(
            Method::GET,
            "/journal-reason-types",
            Requires(P::BillingView),
        ),
        r(
            Method::POST,
            "/journal-reason-types",
            Requires(P::JournalsManage),
        ),
        r(
            Method::PUT,
            "/journal-reason-types/{id}",
            Requires(P::JournalsManage),
        ),
        r(Method::GET, "/remittances", Requires(P::BillingView)),
        r(Method::POST, "/remittances", Requires(P::PaymentsManage)),
        r(Method::GET, "/remittances/{id}", Requires(P::BillingView)),
        r(
            Method::POST,
            "/remittances/{id}/allocations",
            Requires(P::PaymentsManage),
        ),
        // billing: statements
        r(
            Method::GET,
            "/accounts/{id}/statement",
            Requires(P::BillingView),
        ),
        // booking: setup data
        r(Method::GET, "/appointment-types", Requires(P::DiaryView)),
        r(
            Method::POST,
            "/appointment-types",
            Requires(P::BookingManageSettings),
        ),
        r(
            Method::PUT,
            "/appointment-types/{id}",
            Requires(P::BookingManageSettings),
        ),
        r(Method::GET, "/locations", Requires(P::DiaryView)),
        r(
            Method::POST,
            "/locations",
            Requires(P::BookingManageSettings),
        ),
        r(
            Method::PUT,
            "/locations/{id}",
            Requires(P::BookingManageSettings),
        ),
        r(
            Method::GET,
            "/locations/{location_id}/rooms",
            Requires(P::DiaryView),
        ),
        r(
            Method::POST,
            "/locations/{location_id}/rooms",
            Requires(P::BookingManageSettings),
        ),
        r(
            Method::PUT,
            "/rooms/{id}",
            Requires(P::BookingManageSettings),
        ),
        r(
            Method::GET,
            "/providers/{provider_id}/working-hours",
            Requires(P::DiaryView),
        ),
        r(
            Method::POST,
            "/providers/{provider_id}/working-hours",
            Requires(P::BookingManageSettings),
        ),
        r(
            Method::DELETE,
            "/working-hours/{id}",
            Requires(P::BookingManageSettings),
        ),
        r(
            Method::GET,
            "/working-hour-exceptions",
            Requires(P::DiaryView),
        ),
        r(
            Method::POST,
            "/locations/{location_id}/working-hour-exceptions",
            Requires(P::BookingManageSettings),
        ),
        r(
            Method::DELETE,
            "/working-hour-exceptions/{id}",
            Requires(P::BookingManageSettings),
        ),
        r(Method::GET, "/reports/kpis", Requires(P::ReportsView)),
        r(Method::GET, "/reports/cashflow", Requires(P::ReportsView)),
        r(
            Method::GET,
            "/reports/registrations",
            Requires(P::ReportsView),
        ),
        r(
            Method::GET,
            "/reports/debtors-ageing",
            Requires(P::ReportsView),
        ),
        r(
            Method::GET,
            "/reports/claims-funnel",
            Requires(P::ReportsView),
        ),
        r(
            Method::GET,
            "/reports/claims-funnel/rejection-reasons",
            Requires(P::ReportsView),
        ),
        r(
            Method::GET,
            "/reports/revenue/practitioners",
            Requires(P::ReportsFinancial),
        ),
        r(
            Method::GET,
            "/reports/revenue/medical-aids",
            Requires(P::ReportsView),
        ),
        r(
            Method::GET,
            "/reports/revenue/tariffs",
            Requires(P::ReportsView),
        ),
        r(
            Method::GET,
            "/reports/revenue/icd10-chapters",
            Requires(P::ReportsView),
        ),
        r(
            Method::POST,
            "/patients/{patient_id}/encounters",
            Requires(P::EncountersManage),
        ),
        r(
            Method::GET,
            "/persons/{person_id}/encounters",
            Requires(P::PatientsView),
        ),
        r(Method::GET, "/encounters/{id}", Requires(P::PatientsView)),
        r(
            Method::POST,
            "/encounters/{id}/complete",
            Requires(P::EncountersManage),
        ),
        r(
            Method::POST,
            "/encounters/{id}/cancel",
            Requires(P::EncountersManage),
        ),
        r(
            Method::GET,
            "/encounters/{encounter_id}/note",
            Requires(P::ClinicalNotesView),
        ),
        r(
            Method::PUT,
            "/encounters/{encounter_id}/note",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::POST,
            "/encounters/{encounter_id}/note/sign",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::GET,
            "/encounters/{encounter_id}/note/addenda",
            Requires(P::ClinicalNotesView),
        ),
        r(
            Method::POST,
            "/encounters/{encounter_id}/note/addenda",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::GET,
            "/note-templates",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::POST,
            "/note-templates",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::PATCH,
            "/note-templates/{id}",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::GET,
            "/encounters/{encounter_id}/vitals",
            Requires(P::ClinicalNotesView),
        ),
        r(
            Method::PUT,
            "/encounters/{encounter_id}/vitals",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::GET,
            "/persons/{person_id}/vitals",
            Requires(P::ClinicalNotesView),
        ),
        r(
            Method::GET,
            "/persons/{person_id}/allergies",
            Requires(P::ClinicalNotesView),
        ),
        r(
            Method::POST,
            "/persons/{person_id}/allergies",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::PATCH,
            "/allergies/{id}",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::GET,
            "/persons/{person_id}/chronic-conditions",
            Requires(P::ClinicalNotesView),
        ),
        r(
            Method::POST,
            "/persons/{person_id}/chronic-conditions",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::PATCH,
            "/chronic-conditions/{id}",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::GET,
            "/encounters/{encounter_id}/diagnoses",
            Requires(P::ClinicalNotesView),
        ),
        r(
            Method::POST,
            "/encounters/{encounter_id}/diagnoses",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::DELETE,
            "/diagnoses/{id}",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::POST,
            "/diagnoses/{id}/primary",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::GET,
            "/encounters/{encounter_id}/prescription",
            Requires(P::ClinicalNotesView),
        ),
        r(
            Method::POST,
            "/encounters/{encounter_id}/prescription/items",
            Requires(P::PrescriptionsPrescribe),
        ),
        r(
            Method::DELETE,
            "/prescription-items/{id}",
            Requires(P::PrescriptionsPrescribe),
        ),
        r(
            Method::POST,
            "/encounters/{encounter_id}/prescription/repeat-chronic",
            Requires(P::PrescriptionsPrescribe),
        ),
        r(
            Method::GET,
            "/letter-templates",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::POST,
            "/letter-templates",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::PATCH,
            "/letter-templates/{id}",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::GET,
            "/encounters/{encounter_id}/letters",
            Requires(P::ClinicalNotesView),
        ),
        r(
            Method::POST,
            "/encounters/{encounter_id}/letters",
            Requires(P::ClinicalNotesWrite),
        ),
        r(
            Method::GET,
            "/persons/{id}/letters",
            Requires(P::ClinicalNotesView),
        ),
        r(Method::GET, "/letters/{id}", Requires(P::ClinicalNotesView)),
    ]
}

fn app() -> Router {
    // Port 1 refuses connections; fail fast if a handler reaches the DB.
    let pool = PgPoolOptions::new()
        .acquire_timeout(Duration::from_millis(250))
        .connect_lazy(&config().database_url)
        .unwrap();
    modules::router().with_state(AppState::new(pool, config()))
}

async fn send(
    method: &Method,
    path: &str,
    bearer: Option<String>,
) -> (StatusCode, serde_json::Value) {
    let mut req = Request::builder().method(method.clone()).uri(path);
    if let Some(t) = bearer {
        req = req.header(header::AUTHORIZATION, format!("Bearer {t}"));
    }
    let body = if matches!(*method, Method::GET | Method::DELETE) {
        Body::empty()
    } else {
        req = req.header(header::CONTENT_TYPE, "application/json");
        Body::from("{}")
    };
    let response = app().oneshot(req.body(body).unwrap()).await.unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null),
    )
}

fn all_except(p: Permission) -> Vec<Permission> {
    Permission::ALL
        .iter()
        .copied()
        .filter(|x| *x != p)
        .collect()
}

fn passed_guard(status: StatusCode) -> bool {
    status != StatusCode::UNAUTHORIZED && status != StatusCode::FORBIDDEN
}

#[tokio::test]
async fn every_protected_route_requires_a_token() {
    for (m, p, _) in routes() {
        let (status, body) = send(&m, &p, None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{m} {p}");
        assert_eq!(body["error"]["code"], "unauthorized", "{m} {p}");
    }
}

#[tokio::test]
async fn invalid_tokens_are_rejected_everywhere() {
    for (m, p, _) in routes() {
        let (status, _) = send(&m, &p, Some("not.a.jwt".into())).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{m} {p}");
    }
}

#[tokio::test]
async fn practice_routes_need_a_selected_practice() {
    for (m, p, guard) in routes() {
        if matches!(guard, Guard::Authenticated) {
            continue;
        }
        let (status, _) = send(&m, &p, Some(token(None, Permission::ALL))).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{m} {p}");
    }
}

#[tokio::test]
async fn each_route_demands_exactly_its_permission() {
    for (m, p, guard) in routes() {
        let Guard::Requires(perm) = guard else {
            continue;
        };

        let (status, body) = send(&m, &p, Some(token(Some(TENANT), &all_except(perm)))).await;
        assert_eq!(
            status,
            StatusCode::FORBIDDEN,
            "{m} {p} must require {}",
            perm.key()
        );
        assert_eq!(body["error"]["code"], "forbidden");

        let (status, _) = send(&m, &p, Some(token(Some(TENANT), &[perm]))).await;
        assert!(
            passed_guard(status),
            "{m} {p} should accept {} alone, got {status}",
            perm.key()
        );
    }
}

#[tokio::test]
async fn authenticated_and_in_practice_routes_need_no_permissions() {
    for (m, p, guard) in routes() {
        let tenant = match guard {
            Guard::Authenticated => None,
            Guard::InPractice => Some(TENANT),
            Guard::Requires(_) => continue,
        };
        let (status, _) = send(&m, &p, Some(token(tenant, &[]))).await;
        assert!(passed_guard(status), "{m} {p} got {status}");
    }
}

#[tokio::test]
async fn permission_catalogue_is_served_without_the_database() {
    let (status, body) = send(
        &Method::GET,
        "/permissions",
        Some(token(Some(TENANT), &[Permission::RolesView])),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body.as_array().unwrap().len(), Permission::ALL.len());
}

#[tokio::test]
async fn database_outage_is_a_generic_500() {
    let (status, body) = send(
        &Method::GET,
        "/roles",
        Some(token(Some(TENANT), &[Permission::RolesView])),
    )
    .await;
    assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(body["error"]["message"], "Something went wrong");
    assert!(
        !body.to_string().contains("127.0.0.1"),
        "no connection details leak"
    );
}

#[tokio::test]
async fn public_routes() {
    let (status, _) = send(&Method::GET, "/health", None).await;
    assert_eq!(status, StatusCode::OK);
    // Refresh, switch and logout authenticate with the refresh cookie, not a bearer token.
    for path in ["/auth/refresh", "/auth/switch-practice"] {
        let (status, _) = send(&Method::POST, path, None).await;
        assert!(
            status == StatusCode::UNAUTHORIZED || status == StatusCode::UNPROCESSABLE_ENTITY,
            "{path}: {status}"
        );
    }
    let (status, _) = send(&Method::POST, "/auth/logout", None).await;
    assert_eq!(
        status,
        StatusCode::NO_CONTENT,
        "logout without a cookie is a no-op"
    );
}

#[tokio::test]
async fn malformed_bodies_and_ids_are_client_errors() {
    let t = Some(token(Some(TENANT), Permission::ALL));
    let (status, _) = send(&Method::GET, "/roles/not-a-uuid", t.clone()).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    // `{}` is missing required fields.
    let (status, _) = send(&Method::POST, "/patient-files", t).await;
    assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY);
}

#[tokio::test]
async fn posted_money_has_no_edit_or_delete_endpoints() {
    let t = Some(token(Some(TENANT), Permission::ALL));
    for (m, p) in [
        (Method::DELETE, "/invoices/{id}"),
        (Method::PATCH, "/invoices/{id}"),
        (Method::PUT, "/invoices/{id}"),
        (Method::DELETE, "/transactions/{id}"),
        (Method::PATCH, "/transactions/{id}"),
        (Method::DELETE, "/remittances/{id}"),
    ] {
        let (status, _) = send(&m, &p.replace("{id}", ID), t.clone()).await;
        assert_eq!(status, StatusCode::METHOD_NOT_ALLOWED, "{m} {p}");
    }
}

#[tokio::test]
async fn statement_date_must_parse() {
    let t = Some(token(Some(TENANT), &[Permission::BillingView]));
    let (status, _) = send(
        &Method::GET,
        &format!("/accounts/{ID}/statement?as_of=yesterday"),
        t,
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn unknown_routes_404() {
    let (status, _) = send(
        &Method::GET,
        "/patients",
        Some(token(Some(TENANT), Permission::ALL)),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::NOT_FOUND,
        "no bulk patient listing endpoint exists"
    );
    let (status, _) = send(
        &Method::DELETE,
        &format!("/persons/{}", Uuid::nil()),
        Some(token(Some(TENANT), Permission::ALL)),
    )
    .await;
    assert_eq!(
        status,
        StatusCode::METHOD_NOT_ALLOWED,
        "persons are never deleted via the API"
    );
}
