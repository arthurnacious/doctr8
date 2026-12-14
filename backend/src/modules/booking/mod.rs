//! Booking.
//!
//! * `appointment_types` — name, default duration, colour, default tariffs
//! * `locations`         — practice sites, and the rooms within them
//! * `schedules`         — practitioner working hours and their exceptions
//!
//! Practitioners are the practice's own `providers` (billing module,
//! kind = 'practice'); booking introduces no separate identity for them.
//! Appointments, availability and the diary arrive in later stages.

pub mod appointment_types;
pub mod locations;
pub mod schedules;

use axum::Router;

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new().merge(appointment_types::router()).merge(locations::router()).merge(schedules::router())
}
