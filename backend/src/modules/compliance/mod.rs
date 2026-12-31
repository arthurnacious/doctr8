//! POPIA compliance: who viewed a patient's clinical record (`access_log`),
//! data subject requests — export, correction, deletion (`data_requests`) —
//! and practice-level retention review (`retention`).

pub mod access_log;
pub mod data_requests;
pub mod retention;

use axum::Router;

use crate::state::AppState;

pub fn router() -> Router<AppState> {
    Router::new()
        .merge(access_log::router())
        .merge(data_requests::router())
        .merge(retention::router())
}
