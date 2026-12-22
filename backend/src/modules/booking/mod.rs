//! Booking.
//!
//! * `appointment_types` — name, default duration, colour, default tariffs
//! * `locations`         — practice sites, and the rooms within them
//! * `schedules`         — practitioner working hours and their exceptions
//! * `appointments`      — booking, walk-ins, status and free slots
//! * `reminders`         — reminder settings and the reminder queue
//! * `waiting_list`      — patients wanting an earlier slot
//!
//! Practitioners are the practice's own `providers` (billing module,
//! kind = 'practice'); booking introduces no separate identity for them.
//! The diary (stage 3) is the frontend screen built on `appointments`.

pub mod appointment_types;
pub mod appointments;
pub mod locations;
pub mod reminders;
pub mod schedules;
pub mod waiting_list;

use axum::Router;

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .merge(appointment_types::router())
        .merge(locations::router())
        .merge(schedules::router())
        .merge(appointments::router())
        .merge(reminders::router())
        .merge(waiting_list::router())
}
