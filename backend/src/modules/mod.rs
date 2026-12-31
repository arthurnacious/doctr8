pub mod access;
pub mod billing;
pub mod booking;
pub mod clinical;
pub mod coding;
pub mod compliance;
pub mod people;
pub mod reporting;

use axum::Router;

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .merge(crate::common::health::router())
        .merge(access::router())
        .merge(people::router())
        .merge(coding::router())
        .merge(billing::router())
        .merge(booking::router())
        .merge(clinical::router())
        .merge(compliance::router())
        .merge(reporting::router())
        .merge(crate::common::ws::router())
}
