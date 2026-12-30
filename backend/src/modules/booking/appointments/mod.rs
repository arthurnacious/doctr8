//! Appointments: booking, walk-ins, status transitions and the free-slots
//! availability search. Double booking a practitioner or room is prevented
//! by `appointments_practitioner_no_overlap` / `appointments_room_no_overlap`
//! — GiST exclusion constraints on the time range, not just the checks
//! here — unless the appointment is deliberately overbooked.

pub mod dto;
pub mod handler;
pub mod repository;
pub mod service;

use axum::{Router, routing::get};

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/appointments", get(handler::list).post(handler::book))
        .route(
            "/appointments/walk-in",
            axum::routing::post(handler::walk_in),
        )
        .route("/appointments/free-slots", get(handler::free_slots))
        .route(
            "/appointments/{id}",
            get(handler::get).put(handler::reschedule),
        )
        .route(
            "/appointments/{id}/status",
            axum::routing::put(handler::set_status),
        )
}
