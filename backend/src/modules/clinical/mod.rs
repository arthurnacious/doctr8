//! The clinical record: encounters, consultation notes, vitals, allergies
//! and chronic conditions today; diagnoses/prescriptions/documents in later
//! stages.

pub mod allergies;
pub mod chronic_conditions;
pub mod encounters;
pub mod notes;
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
}
