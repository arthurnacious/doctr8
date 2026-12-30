//! Patient documents: metadata only. No `Debug` on anything holding file
//! bytes or the original filename (it's often the patient's own name).
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::{
    error::{AppError, AppResult},
    validation,
};

pub const MAX_SIZE_BYTES: usize = 20 * 1024 * 1024;

/// Real, sniffed file types this practice can store — checked against the
/// file's magic bytes, never the browser's content-type or the filename's
/// extension.
const ALLOWED_MIME: &[&str] = &["application/pdf", "image/jpeg", "image/png", "image/webp"];

#[derive(Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DocType {
    IdDocument,
    ProofOfAddress,
    MedicalAidCard,
    ReferralLetter,
    Report,
    ConsentForm,
    Other,
}

impl DocType {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::IdDocument => "id_document",
            Self::ProofOfAddress => "proof_of_address",
            Self::MedicalAidCard => "medical_aid_card",
            Self::ReferralLetter => "referral_letter",
            Self::Report => "report",
            Self::ConsentForm => "consent_form",
            Self::Other => "other",
        }
    }

    pub fn from_str(s: &str) -> AppResult<Self> {
        Ok(match s {
            "id_document" => Self::IdDocument,
            "proof_of_address" => Self::ProofOfAddress,
            "medical_aid_card" => Self::MedicalAidCard,
            "referral_letter" => Self::ReferralLetter,
            "report" => Self::Report,
            "consent_form" => Self::ConsentForm,
            "other" => Self::Other,
            _ => return Err(AppError::validation("Unknown document type")),
        })
    }
}

/// What the handler collects from the multipart upload, before validation.
pub struct DocumentUpload {
    pub doc_type: String,
    pub note: Option<String>,
    pub filename: Option<String>,
    pub bytes: Vec<u8>,
    /// Set when uploaded from a visit (e.g. a lab result or scan) — kept
    /// alongside the usual person-scoped document, not instead of it.
    pub encounter_id: Option<Uuid>,
}

/// Validated and ready to store.
pub struct NewDocument {
    pub doc_type: &'static str,
    pub original_filename: String,
    pub content_type: &'static str,
    pub size_bytes: i64,
    pub note: Option<String>,
    pub bytes: Vec<u8>,
    pub encounter_id: Option<Uuid>,
}

impl DocumentUpload {
    pub fn validate(self) -> AppResult<NewDocument> {
        let doc_type = DocType::from_str(&self.doc_type)?.as_str();
        let note = validation::optional_text("note", self.note.as_deref(), 500)?;
        let original_filename =
            validation::text("file", self.filename.as_deref().unwrap_or(""), 255)
                .unwrap_or_else(|_| "document".to_owned());

        if self.bytes.is_empty() {
            return Err(AppError::validation("Choose a file to upload"));
        }
        if self.bytes.len() > MAX_SIZE_BYTES {
            return Err(AppError::validation(format!(
                "Files must be {} MB or smaller",
                MAX_SIZE_BYTES / (1024 * 1024)
            )));
        }
        let sniffed = infer::get(&self.bytes).map(|t| t.mime_type());
        let content_type = sniffed
            .and_then(|mime| ALLOWED_MIME.iter().find(|&&m| m == mime))
            .copied()
            .ok_or_else(|| {
                AppError::validation("Only PDF, JPEG, PNG or WEBP files are accepted")
            })?;

        Ok(NewDocument {
            doc_type,
            original_filename,
            content_type,
            size_bytes: self.bytes.len() as i64,
            note,
            bytes: self.bytes,
            encounter_id: self.encounter_id,
        })
    }
}

#[derive(Serialize, sqlx::FromRow)]
pub struct DocumentResponse {
    pub id: Uuid,
    pub person_id: Uuid,
    pub encounter_id: Option<Uuid>,
    pub doc_type: String,
    pub original_filename: String,
    pub content_type: String,
    pub size_bytes: i64,
    pub note: Option<String>,
    pub uploaded_by: Option<Uuid>,
    pub created_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct DownloadLink {
    pub url: String,
    pub expires_in_secs: u64,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pdf_bytes() -> Vec<u8> {
        b"%PDF-1.4\n%fake pdf for tests\n".to_vec()
    }

    fn upload(bytes: Vec<u8>) -> DocumentUpload {
        DocumentUpload {
            doc_type: "id_document".into(),
            note: None,
            filename: Some("scan.pdf".into()),
            bytes,
            encounter_id: None,
        }
    }

    #[test]
    fn accepts_a_real_pdf() {
        let n = upload(pdf_bytes()).validate().unwrap();
        assert_eq!(n.content_type, "application/pdf");
        assert_eq!(n.doc_type, "id_document");
        assert_eq!(n.original_filename, "scan.pdf");
    }

    #[test]
    fn rejects_empty_file() {
        assert!(upload(vec![]).validate().is_err());
    }

    #[test]
    fn rejects_an_unknown_type_even_with_a_pdf_name() {
        let mut u = upload(b"just some text, not really a pdf".to_vec());
        u.filename = Some("fake.pdf".into());
        let err = u.validate().err().unwrap();
        assert!(err.to_string().contains("PDF, JPEG, PNG or WEBP"));
    }

    #[test]
    fn rejects_oversized_files() {
        let mut u = upload(pdf_bytes());
        u.bytes = vec![0u8; MAX_SIZE_BYTES + 1];
        // Pad with the PDF header so it would sniff fine if size didn't matter.
        u.bytes[..8].copy_from_slice(b"%PDF-1.4");
        assert!(
            u.validate()
                .err()
                .unwrap()
                .to_string()
                .contains("MB or smaller")
        );
    }

    #[test]
    fn rejects_unknown_document_type() {
        let mut u = upload(pdf_bytes());
        u.doc_type = "x-ray".into();
        assert!(u.validate().is_err());
    }

    #[test]
    fn falls_back_to_a_generic_filename() {
        let mut u = upload(pdf_bytes());
        u.filename = None;
        assert_eq!(u.validate().unwrap().original_filename, "document");
    }
}
