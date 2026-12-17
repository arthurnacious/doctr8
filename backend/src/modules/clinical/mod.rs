//! The clinical record: encounters today, notes/vitals/diagnoses/
//! prescriptions/documents in later stages.

pub mod encounters;

use axum::Router;

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new().merge(encounters::router())
}
