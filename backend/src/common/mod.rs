//! Cross-cutting code shared by every module.

pub mod audit;
pub mod auth;
pub mod db;
pub mod error;
pub mod field_crypto;
pub mod guard;
pub mod health;
pub mod jwt;
pub mod password;
pub mod permission;
pub mod rate_limit;
pub mod security_headers;
pub mod storage;
pub mod validation;
pub mod ws;

#[cfg(test)]
pub mod test_support;
