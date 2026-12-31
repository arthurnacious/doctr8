//! Response headers every reply gets, regardless of route or status.
//!
//! This API only ever serves JSON (no HTML), so the CSP here is maximally
//! strict (`default-src 'none'`) — there's nothing for a browser to execute
//! or render from this origin's API responses in the first place. The
//! frontend, which *does* serve HTML, sets its own CSP suited to a React SPA
//! (see `frontend/vite.config.ts`).

use axum::http::HeaderValue;
use tower_http::set_header::SetResponseHeaderLayer;

const HSTS: &str = "max-age=63072000; includeSubDomains; preload";
const CSP: &str = "default-src 'none'; frame-ancestors 'none'";
const FRAME_OPTIONS: &str = "DENY";
const CONTENT_TYPE_OPTIONS: &str = "nosniff";
const REFERRER_POLICY: &str = "no-referrer";

/// Apply with `.layer(...)` once, outermost so it covers every response
/// including error responses (`SetResponseHeaderLayer` only sets a header
/// if the inner service didn't already set one, so a handler can still
/// override any of these deliberately).
pub fn layers<S>(router: axum::Router<S>) -> axum::Router<S>
where
    S: Clone + Send + Sync + 'static,
{
    router
        .layer(SetResponseHeaderLayer::if_not_present(
            axum::http::header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static(HSTS),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            axum::http::header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(CSP),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            axum::http::header::X_FRAME_OPTIONS,
            HeaderValue::from_static(FRAME_OPTIONS),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            axum::http::header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static(CONTENT_TYPE_OPTIONS),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            axum::http::header::REFERRER_POLICY,
            HeaderValue::from_static(REFERRER_POLICY),
        ))
}

#[cfg(test)]
mod tests {
    use axum::{Router, body::Body, http::Request, routing::get};
    use tower::ServiceExt;

    use super::*;

    #[tokio::test]
    async fn every_response_carries_the_hardening_headers() {
        let app: Router<()> = layers(Router::new().route("/x", get(|| async { "ok" })));
        let res = app
            .oneshot(Request::builder().uri("/x").body(Body::empty()).unwrap())
            .await
            .unwrap();

        let h = res.headers();
        assert_eq!(
            h.get(axum::http::header::STRICT_TRANSPORT_SECURITY)
                .unwrap(),
            HSTS
        );
        assert_eq!(
            h.get(axum::http::header::CONTENT_SECURITY_POLICY).unwrap(),
            CSP
        );
        assert_eq!(
            h.get(axum::http::header::X_FRAME_OPTIONS).unwrap(),
            FRAME_OPTIONS
        );
        assert_eq!(
            h.get(axum::http::header::X_CONTENT_TYPE_OPTIONS).unwrap(),
            CONTENT_TYPE_OPTIONS
        );
        assert_eq!(
            h.get(axum::http::header::REFERRER_POLICY).unwrap(),
            REFERRER_POLICY
        );
    }

    #[tokio::test]
    async fn applies_equally_to_error_responses() {
        let app: Router<()> = layers(Router::new().route(
            "/boom",
            get(|| async { axum::http::StatusCode::INTERNAL_SERVER_ERROR }),
        ));
        let res = app
            .oneshot(Request::builder().uri("/boom").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert!(
            res.headers()
                .get(axum::http::header::X_FRAME_OPTIONS)
                .is_some()
        );
    }
}
