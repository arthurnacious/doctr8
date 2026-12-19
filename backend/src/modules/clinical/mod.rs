//! The clinical record: encounters, consultation notes, vitals, allergies,
//! chronic conditions, diagnoses, prescriptions, referral letters and sick
//! notes.

pub mod allergies;
pub mod chronic_conditions;
pub mod diagnoses;
pub mod encounters;
pub mod letters;
pub mod notes;
pub mod prescriptions;
pub mod vitals;

use axum::Router;

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .merge(encounters::router())
        .merge(notes::router())
        .merge(vitals::router())
        .merge(allergies::router())
        .merge(chronic_conditions::router())
        .merge(diagnoses::router())
        .merge(prescriptions::router())
        .merge(letters::router())
}
