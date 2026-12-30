//! Appointment reminders: a provider-agnostic queue (see `provider.rs`) of
//! SMS/WhatsApp/email reminders, sent at the lead times the practice
//! chooses (`reminder_settings`). Scheduled when an appointment is booked
//! or rescheduled, and withdrawn when it's cancelled or no-showed; see
//! `service::schedule_reminders` / `service::skip_reminders`, called from
//! `booking::appointments::service`. The dispatch loop itself
//! (`service::run_reminder_dispatch_loop`) is spawned once in `main.rs`.

pub mod dto;
pub mod handler;
pub mod provider;
pub mod repository;
pub mod service;

use axum::{Router, routing::get};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/reminder-settings",
            get(handler::list).post(handler::create),
        )
        .route(
            "/reminder-settings/{id}",
            axum::routing::put(handler::update).delete(handler::delete),
        )
}
