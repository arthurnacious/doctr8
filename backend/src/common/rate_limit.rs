//! A small in-process limiter for failed authentication attempts.
//!
//! Counts *failures* only (a correct password immediately clears a key's
//! count), over a fixed window, keyed by whatever the caller chooses —
//! `login` keys by `(client ip, email)` so one bad actor can't lock out a
//! real user by spraying their email from everywhere, and a real user
//! mistyping their own password doesn't get blocked by someone else's
//! attempts against a different account from the same IP.
//!
//! This is per-process: each ECS task tracks its own counters, so the
//! effective limit under production's multiple tasks is `limit × task
//! count`, not a single global `limit`. Documented in
//! `docs/SECURITY-REVIEW.md` as a known limitation — a shared store
//! (Redis/DynamoDB) would make it exact across tasks, which isn't needed
//! to close the finding this exists for (unlimited, free password
//! guessing) but is worth doing before relying on this as the *only*
//! control against credential stuffing at scale.

use std::{
    collections::HashMap,
    sync::Mutex,
    time::{Duration, Instant},
};

use crate::common::error::AppError;

struct Window {
    failures: u32,
    started_at: Instant,
}

pub struct RateLimiter {
    max_failures: u32,
    window: Duration,
    state: Mutex<HashMap<String, Window>>,
}

impl RateLimiter {
    pub fn new(max_failures: u32, window: Duration) -> Self {
        Self {
            max_failures,
            window,
            state: Mutex::new(HashMap::new()),
        }
    }

    /// Call before attempting the real check. Errs if this key is currently
    /// locked out.
    pub fn check(&self, key: &str) -> Result<(), AppError> {
        let mut state = self.state.lock().expect("rate limiter mutex poisoned");
        if let Some(w) = state.get(key) {
            let elapsed = w.started_at.elapsed();
            if elapsed >= self.window {
                state.remove(key);
            } else if w.failures >= self.max_failures {
                let retry_after_secs = (self.window - elapsed).as_secs().max(1);
                return Err(AppError::RateLimited { retry_after_secs });
            }
        }
        Ok(())
    }

    /// Call on a failed attempt. Starts or extends this key's window.
    pub fn record_failure(&self, key: &str) {
        let mut state = self.state.lock().expect("rate limiter mutex poisoned");
        let now = Instant::now();
        match state.get_mut(key) {
            Some(w) if now.duration_since(w.started_at) < self.window => w.failures += 1,
            _ => {
                state.insert(
                    key.to_owned(),
                    Window {
                        failures: 1,
                        started_at: now,
                    },
                );
            }
        }
    }

    /// Call on success. A correct password shouldn't still count a run of
    /// earlier typos against the next genuine mistake.
    pub fn clear(&self, key: &str) {
        self.state
            .lock()
            .expect("rate limiter mutex poisoned")
            .remove(key);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_up_to_the_limit_then_blocks() {
        let rl = RateLimiter::new(3, Duration::from_secs(60));
        for _ in 0..3 {
            rl.check("k").unwrap();
            rl.record_failure("k");
        }
        let err = rl.check("k").unwrap_err();
        assert!(matches!(err, AppError::RateLimited { retry_after_secs } if retry_after_secs > 0));
    }

    #[test]
    fn success_clears_the_window() {
        let rl = RateLimiter::new(2, Duration::from_secs(60));
        rl.check("k").unwrap();
        rl.record_failure("k");
        rl.clear("k");
        rl.check("k").unwrap();
        rl.record_failure("k");
        rl.check("k").unwrap(); // still only one failure since the clear
    }

    #[test]
    fn different_keys_are_independent() {
        let rl = RateLimiter::new(1, Duration::from_secs(60));
        rl.record_failure("a");
        assert!(rl.check("a").is_err());
        assert!(rl.check("b").is_ok(), "a different key is never affected");
    }

    #[test]
    fn window_expires_and_resets() {
        let rl = RateLimiter::new(1, Duration::from_millis(20));
        rl.record_failure("k");
        assert!(rl.check("k").is_err());
        std::thread::sleep(Duration::from_millis(30));
        assert!(rl.check("k").is_ok(), "the window has elapsed");
    }
}
