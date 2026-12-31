//! Field-level encryption for values that must never be stored in plain
//! text (ID and passport numbers — see `docs/SECURITY-REVIEW.md`'s POPIA
//! section). AES-256-GCM for the value itself, plus a separate keyed hash
//! of the same (normalised) value so it can still be searched and its
//! uniqueness enforced without ever comparing plaintext in SQL.

use aes_gcm::{
    Aes256Gcm, Key, Nonce,
    aead::{Aead, KeyInit},
};
use hmac::{Hmac, Mac};
use rand::RngCore;
use sha2::Sha256;

use super::error::{AppError, AppResult};

pub const KEY_LEN: usize = 32;
const NONCE_LEN: usize = 12;

#[derive(Clone)]
pub struct FieldKey(Key<Aes256Gcm>);

impl FieldKey {
    pub fn from_bytes(bytes: &[u8; KEY_LEN]) -> Self {
        Self(*Key::<Aes256Gcm>::from_slice(bytes))
    }

    /// Parse the `FIELD_ENCRYPTION_KEY` env value: base64 of exactly
    /// `KEY_LEN` raw bytes. Generate one with `openssl rand -base64 32`.
    pub fn from_base64(s: &str) -> anyhow::Result<Self> {
        use base64::Engine;
        let raw = base64::engine::general_purpose::STANDARD.decode(s.trim())?;
        let bytes: [u8; KEY_LEN] = raw.try_into().map_err(|v: Vec<u8>| {
            anyhow::anyhow!(
                "FIELD_ENCRYPTION_KEY must decode to {KEY_LEN} bytes, got {}",
                v.len()
            )
        })?;
        Ok(Self::from_bytes(&bytes))
    }

    /// Encrypt one field's value. Returns `(ciphertext, nonce)`, both
    /// stored verbatim. The nonce isn't secret, only ever used once per
    /// encryption (freshly random here), which is what AES-GCM requires.
    pub fn encrypt(&self, plaintext: &str) -> (Vec<u8>, Vec<u8>) {
        let cipher = Aes256Gcm::new(&self.0);
        let mut nonce_bytes = [0u8; NONCE_LEN];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_bytes())
            .expect("AES-GCM encryption does not fail for valid key/nonce lengths");
        (ciphertext, nonce_bytes.to_vec())
    }

    /// Decrypt a value `encrypt` produced. Fails only on data corruption
    /// or a wrong/rotated key — never expected in normal operation, so
    /// callers treat it as an internal error, not a user-facing one.
    pub fn decrypt(&self, ciphertext: &[u8], nonce: &[u8]) -> AppResult<String> {
        let cipher = Aes256Gcm::new(&self.0);
        let nonce = Nonce::from_slice(nonce);
        let plaintext = cipher
            .decrypt(nonce, ciphertext)
            .map_err(|_| AppError::Internal(anyhow::anyhow!("field decryption failed")))?;
        String::from_utf8(plaintext)
            .map_err(|_| AppError::Internal(anyhow::anyhow!("decrypted field was not valid UTF-8")))
    }

    /// `(ciphertext, nonce)` columns back to plaintext, when both are
    /// present; `None` when the field itself was never set.
    pub fn decrypt_optional(
        &self,
        ciphertext: Option<&[u8]>,
        nonce: Option<&[u8]>,
    ) -> AppResult<Option<String>> {
        match (ciphertext, nonce) {
            (Some(c), Some(n)) => self.decrypt(c, n).map(Some),
            _ => Ok(None),
        }
    }

    /// Keyed hash of an already-normalised value (same casing/whitespace
    /// rules the plaintext was validated with), for exact-match search and
    /// uniqueness. Domain-separated from the encryption use of this same
    /// key by a fixed, distinct label, so one master key safely serves
    /// both purposes without the hash leaking anything about the cipher.
    pub fn keyed_hash(&self, normalised: &str) -> Vec<u8> {
        let mut mac = <Hmac<Sha256> as Mac>::new_from_slice(self.0.as_slice())
            .expect("HMAC accepts any key length");
        mac.update(b"doctr8.field_hash.v1:");
        mac.update(normalised.as_bytes());
        mac.finalize().into_bytes().to_vec()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key() -> FieldKey {
        FieldKey::from_bytes(&[7u8; KEY_LEN])
    }

    #[test]
    fn round_trips() {
        let k = key();
        let (ct, nonce) = k.encrypt("8001015009087");
        assert_eq!(k.decrypt(&ct, &nonce).unwrap(), "8001015009087");
    }

    #[test]
    fn ciphertext_is_not_the_plaintext_and_varies_per_call() {
        let k = key();
        let (ct1, _) = k.encrypt("8001015009087");
        let (ct2, _) = k.encrypt("8001015009087");
        assert_ne!(ct1, ct2, "a fresh random nonce each time, GCM is not ECB");
        assert!(
            !String::from_utf8_lossy(&ct1).contains("8001015009087"),
            "ciphertext must never contain the plaintext"
        );
    }

    #[test]
    fn wrong_key_fails_to_decrypt() {
        let (ct, nonce) = key().encrypt("8001015009087");
        let other = FieldKey::from_bytes(&[9u8; KEY_LEN]);
        assert!(other.decrypt(&ct, &nonce).is_err());
    }

    #[test]
    fn keyed_hash_is_deterministic_and_distinguishes_inputs() {
        let k = key();
        assert_eq!(k.keyed_hash("AB12345"), k.keyed_hash("AB12345"));
        assert_ne!(k.keyed_hash("AB12345"), k.keyed_hash("AB12346"));
    }

    #[test]
    fn hash_does_not_reveal_the_encryption_key() {
        // A different master key must also change the hash — otherwise the
        // "domain separation" label alone would be doing the hashing, and
        // the hash would be guessable without the key.
        let a = key().keyed_hash("8001015009087");
        let b = FieldKey::from_bytes(&[9u8; KEY_LEN]).keyed_hash("8001015009087");
        assert_ne!(a, b);
    }

    #[test]
    fn decrypt_optional_is_none_when_the_field_was_never_set() {
        assert_eq!(key().decrypt_optional(None, None).unwrap(), None);
    }

    #[test]
    fn from_base64_rejects_the_wrong_length() {
        use base64::Engine;
        let short = base64::engine::general_purpose::STANDARD.encode([1u8; 16]);
        assert!(FieldKey::from_base64(&short).is_err());
    }
}
