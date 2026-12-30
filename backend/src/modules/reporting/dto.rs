use chrono::{Datelike, Duration, NaiveDate};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::common::error::{AppError, AppResult};

pub const MAX_RANGE_DAYS: i64 = 400;

#[derive(Deserialize)]
pub struct RangeQuery {
    pub from: NaiveDate,
    pub to: NaiveDate,
    #[serde(default)]
    pub practitioner_id: Option<Uuid>,
}

#[derive(Clone, Copy)]
pub struct Range {
    pub from: NaiveDate,
    pub to: NaiveDate,
    pub practitioner_id: Option<Uuid>,
}

impl RangeQuery {
    pub fn validate(self) -> AppResult<Range> {
        if self.from > self.to {
            return Err(AppError::validation("from must be on or before to"));
        }
        if (self.to - self.from).num_days() > MAX_RANGE_DAYS {
            return Err(AppError::validation(format!(
                "Date ranges are limited to {MAX_RANGE_DAYS} days"
            )));
        }
        Ok(Range {
            from: self.from,
            to: self.to,
            practitioner_id: self.practitioner_id,
        })
    }
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum BucketSize {
    Day,
    Week,
    Month,
}

fn default_bucket() -> BucketSize {
    BucketSize::Day
}

#[derive(Deserialize)]
pub struct SeriesQuery {
    pub from: NaiveDate,
    pub to: NaiveDate,
    #[serde(default)]
    pub practitioner_id: Option<Uuid>,
    #[serde(default = "default_bucket")]
    pub bucket: BucketSize,
}

impl SeriesQuery {
    pub fn validate(self) -> AppResult<(Range, BucketSize)> {
        let range = RangeQuery {
            from: self.from,
            to: self.to,
            practitioner_id: self.practitioner_id,
        }
        .validate()?;
        Ok((range, self.bucket))
    }
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "snake_case")]
pub enum CompareMode {
    PreviousPeriod,
    SamePeriodLastYear,
}

fn default_compare() -> CompareMode {
    CompareMode::PreviousPeriod
}

#[derive(Deserialize)]
pub struct KpiQuery {
    pub from: NaiveDate,
    pub to: NaiveDate,
    #[serde(default)]
    pub practitioner_id: Option<Uuid>,
    #[serde(default = "default_compare")]
    pub compare: CompareMode,
}

impl KpiQuery {
    pub fn validate(self) -> AppResult<(Range, CompareMode)> {
        let range = RangeQuery {
            from: self.from,
            to: self.to,
            practitioner_id: self.practitioner_id,
        }
        .validate()?;
        Ok((range, self.compare))
    }
}

impl CompareMode {
    /// The comparison period: the same number of days immediately before
    /// `from`, or the same from/to dates one year earlier.
    pub fn comparison_range(self, from: NaiveDate, to: NaiveDate) -> (NaiveDate, NaiveDate) {
        match self {
            Self::PreviousPeriod => {
                let len = (to - from).num_days() + 1;
                (from - Duration::days(len), from - Duration::days(1))
            }
            Self::SamePeriodLastYear => (shift_years(from, -1), shift_years(to, -1)),
        }
    }
}

fn shift_years(d: NaiveDate, years: i32) -> NaiveDate {
    let target_year = d.year() + years;
    // 29 February in a year that isn't a leap year the year after becomes 28 February.
    NaiveDate::from_ymd_opt(target_year, d.month(), d.day()).unwrap_or_else(|| {
        NaiveDate::from_ymd_opt(target_year, d.month(), 28).expect("month is always valid")
    })
}

#[derive(Deserialize)]
pub struct RejectionReasonsQuery {
    pub from: NaiveDate,
    pub to: NaiveDate,
    #[serde(default)]
    pub practitioner_id: Option<Uuid>,
    #[serde(default)]
    pub limit: Option<i64>,
}

pub struct RejectionReasonsParams {
    pub range: Range,
    pub limit: i64,
}

impl RejectionReasonsQuery {
    pub fn validate(self) -> AppResult<RejectionReasonsParams> {
        let range = RangeQuery {
            from: self.from,
            to: self.to,
            practitioner_id: self.practitioner_id,
        }
        .validate()?;
        Ok(RejectionReasonsParams {
            range,
            limit: self.limit.unwrap_or(10),
        })
    }
}

#[derive(Deserialize)]
pub struct AsOfQuery {
    #[serde(default)]
    pub as_of: Option<NaiveDate>,
    #[serde(default)]
    pub practitioner_id: Option<Uuid>,
}

/// One day's (or one practitioner's one day's) raw numbers, read either
/// from the `daily_metric` rollup (history) or computed live (today).
/// `new_patient_files`/`new_dependants` are only ever `Some` on the
/// practice-wide row: patients aren't attributed to a practitioner anywhere
/// in this schema.
#[derive(Debug, Clone, Copy, sqlx::FromRow)]
pub struct DayRow {
    pub metric_date: NaiveDate,
    pub billed_cents: i64,
    pub collected_scheme_cents: i64,
    pub collected_patient_cents: i64,
    pub credit_notes_cents: i64,
    pub claims_submitted: i32,
    pub claims_accepted: i32,
    pub claims_rejected: i32,
    pub new_patient_files: Option<i32>,
    pub new_dependants: Option<i32>,
}

#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct MetricTotals {
    pub billed_cents: i64,
    pub collected_scheme_cents: i64,
    pub collected_patient_cents: i64,
    pub credit_notes_cents: i64,
    pub claims_submitted: i64,
    pub claims_accepted: i64,
    pub claims_rejected: i64,
    pub new_patient_files: Option<i64>,
    pub new_dependants: Option<i64>,
}

impl MetricTotals {
    pub fn collected_cents(&self) -> i64 {
        self.collected_scheme_cents + self.collected_patient_cents
    }

    pub fn add_assign(&mut self, other: &DayRow) {
        self.billed_cents += other.billed_cents;
        self.collected_scheme_cents += other.collected_scheme_cents;
        self.collected_patient_cents += other.collected_patient_cents;
        self.credit_notes_cents += other.credit_notes_cents;
        self.claims_submitted += i64::from(other.claims_submitted);
        self.claims_accepted += i64::from(other.claims_accepted);
        self.claims_rejected += i64::from(other.claims_rejected);
        if let Some(n) = other.new_patient_files {
            *self.new_patient_files.get_or_insert(0) += i64::from(n);
        }
        if let Some(n) = other.new_dependants {
            *self.new_dependants.get_or_insert(0) += i64::from(n);
        }
    }
}

#[derive(Serialize)]
pub struct CentsPair {
    pub current: i64,
    pub comparison: i64,
}

#[derive(Serialize)]
pub struct RatePair {
    pub current: f64,
    pub comparison: f64,
}

#[derive(Serialize)]
pub struct PeriodInfo {
    pub from: NaiveDate,
    pub to: NaiveDate,
    pub comparison_from: NaiveDate,
    pub comparison_to: NaiveDate,
}

/// Collection rate and claim rejection rate are both "part / whole" as a
/// percentage; `None` (no claims resolved, nothing billed) renders as 0.0
/// rather than NaN, since a rate chart has nothing to divide by yet.
pub fn rate_pct(numerator: i64, denominator: i64) -> f64 {
    if denominator == 0 {
        0.0
    } else {
        (numerator as f64 / denominator as f64) * 100.0
    }
}

#[derive(Serialize)]
pub struct KpiSet {
    pub collected_cents: CentsPair,
    pub billed_cents: CentsPair,
    pub collection_rate_pct: RatePair,
    pub debtors_over_90_cents: CentsPair,
    pub claim_rejection_rate_pct: RatePair,
    pub period: PeriodInfo,
}

#[derive(Serialize)]
pub struct CashflowPoint {
    pub bucket_start: NaiveDate,
    pub collected_scheme_cents: i64,
    pub collected_patient_cents: i64,
    pub billed_cents: i64,
}

#[derive(Serialize)]
pub struct RegistrationsPoint {
    pub bucket_start: NaiveDate,
    pub new_patient_files: i64,
    pub new_dependants: i64,
}

#[derive(Serialize)]
pub struct DebtorsAgeing {
    pub as_of: NaiveDate,
    #[serde(flatten)]
    pub ageing: crate::modules::billing::statements::dto::Ageing,
}

#[derive(Serialize, Default, Clone, Copy)]
pub struct FunnelStage {
    pub count: i64,
    pub cents: i64,
}

/// The real, tracked claim statuses only. "Short-paid" isn't a status this
/// schema tracks anywhere (claims.status is submitted/accepted/rejected/paid
/// with no concept of a partial settlement) — see the handoff notes.
#[derive(Serialize, Default)]
pub struct ClaimsFunnel {
    pub submitted: FunnelStage,
    pub accepted: FunnelStage,
    pub rejected: FunnelStage,
    pub paid: FunnelStage,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct RejectionReason {
    pub reason: String,
    pub count: i64,
    pub cents: i64,
}

/// A generic labelled amount, reused for every revenue breakdown
/// (practitioner, medical aid, tariff code, ICD-10 chapter). All four use
/// the same definition of "revenue": billed (invoiced), not collected —
/// collected amounts aren't recorded at line level, so a tariff/ICD-10
/// breakdown can only ever be a billed-amount breakdown, and the other two
/// use the same measure for consistency on one "revenue mix" chart.
#[derive(Serialize, sqlx::FromRow)]
pub struct RevenueItem {
    pub id: Option<Uuid>,
    pub code: Option<String>,
    pub label: String,
    pub billed_cents: i64,
}

#[derive(Deserialize)]
pub struct TariffRevenueQuery {
    pub from: NaiveDate,
    pub to: NaiveDate,
    #[serde(default)]
    pub practitioner_id: Option<Uuid>,
    #[serde(default)]
    pub limit: Option<i64>,
}

pub struct TariffRevenueParams {
    pub range: Range,
    pub limit: i64,
}

impl TariffRevenueQuery {
    pub fn validate(self) -> AppResult<TariffRevenueParams> {
        let range = RangeQuery {
            from: self.from,
            to: self.to,
            practitioner_id: self.practitioner_id,
        }
        .validate()?;
        Ok(TariffRevenueParams {
            range,
            limit: self.limit.unwrap_or(10).clamp(1, 50),
        })
    }
}

/// Approximate WHO ICD-10 chapter for a code, derived from its leading
/// letter and (where a chapter splits on it) its numeric prefix — there is
/// no chapter column or lookup table anywhere in this schema. Covers the
/// 22 standard chapters.
pub fn icd10_chapter(code: &str) -> (&'static str, &'static str) {
    let mut chars = code.chars();
    let Some(letter) = chars.next() else {
        return ("0", "Other");
    };
    let digits: String = chars.take_while(char::is_ascii_digit).collect();
    let n: u32 = digits.parse().unwrap_or(0);
    match letter {
        'A' | 'B' => ("I", "Certain infectious and parasitic diseases"),
        'C' => ("II", "Neoplasms"),
        'D' if n <= 48 => ("II", "Neoplasms"),
        'D' => ("III", "Diseases of the blood and blood-forming organs"),
        'E' => ("IV", "Endocrine, nutritional and metabolic diseases"),
        'F' => ("V", "Mental and behavioural disorders"),
        'G' => ("VI", "Diseases of the nervous system"),
        'H' if n <= 59 => ("VII", "Diseases of the eye and adnexa"),
        'H' => ("VIII", "Diseases of the ear and mastoid process"),
        'I' => ("IX", "Diseases of the circulatory system"),
        'J' => ("X", "Diseases of the respiratory system"),
        'K' => ("XI", "Diseases of the digestive system"),
        'L' => ("XII", "Diseases of the skin and subcutaneous tissue"),
        'M' => (
            "XIII",
            "Diseases of the musculoskeletal system and connective tissue",
        ),
        'N' => ("XIV", "Diseases of the genitourinary system"),
        'O' => ("XV", "Pregnancy, childbirth and the puerperium"),
        'P' => (
            "XVI",
            "Certain conditions originating in the perinatal period",
        ),
        'Q' => (
            "XVII",
            "Congenital malformations and chromosomal abnormalities",
        ),
        'R' => ("XVIII", "Symptoms and signs not elsewhere classified"),
        'S' | 'T' => (
            "XIX",
            "Injury, poisoning and certain other consequences of external causes",
        ),
        'V' | 'W' | 'X' | 'Y' => ("XX", "External causes of morbidity and mortality"),
        'Z' => (
            "XXI",
            "Factors influencing health status and contact with health services",
        ),
        'U' => ("XXII", "Codes for special purposes"),
        _ => ("0", "Other"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn previous_period_is_same_length_immediately_before() {
        let from = NaiveDate::from_ymd_opt(2026, 3, 11).unwrap();
        let to = NaiveDate::from_ymd_opt(2026, 3, 20).unwrap(); // 10 days
        let (cf, ct) = CompareMode::PreviousPeriod.comparison_range(from, to);
        assert_eq!(cf, NaiveDate::from_ymd_opt(2026, 3, 1).unwrap());
        assert_eq!(ct, NaiveDate::from_ymd_opt(2026, 3, 10).unwrap());
    }

    #[test]
    fn same_period_last_year_shifts_the_year() {
        let from = NaiveDate::from_ymd_opt(2026, 6, 1).unwrap();
        let to = NaiveDate::from_ymd_opt(2026, 6, 30).unwrap();
        let (cf, ct) = CompareMode::SamePeriodLastYear.comparison_range(from, to);
        assert_eq!(cf, NaiveDate::from_ymd_opt(2025, 6, 1).unwrap());
        assert_eq!(ct, NaiveDate::from_ymd_opt(2025, 6, 30).unwrap());
    }

    #[test]
    fn same_period_last_year_handles_leap_day() {
        let leap_day = NaiveDate::from_ymd_opt(2028, 2, 29).unwrap();
        assert_eq!(
            shift_years(leap_day, -1),
            NaiveDate::from_ymd_opt(2027, 2, 28).unwrap()
        );
    }

    #[test]
    fn range_rejects_backwards_dates() {
        let q = RangeQuery {
            from: NaiveDate::from_ymd_opt(2026, 3, 10).unwrap(),
            to: NaiveDate::from_ymd_opt(2026, 3, 1).unwrap(),
            practitioner_id: None,
        };
        assert!(q.validate().is_err());
    }

    #[test]
    fn range_rejects_huge_ranges() {
        let q = RangeQuery {
            from: NaiveDate::from_ymd_opt(2000, 1, 1).unwrap(),
            to: NaiveDate::from_ymd_opt(2026, 1, 1).unwrap(),
            practitioner_id: None,
        };
        assert!(q.validate().is_err());
    }

    #[test]
    fn rate_pct_avoids_division_by_zero() {
        assert_eq!(rate_pct(5, 0), 0.0);
        assert_eq!(rate_pct(1, 4), 25.0);
    }

    #[test]
    fn metric_totals_add_assign_sums_optional_counts() {
        let mut t = MetricTotals::default();
        let d = NaiveDate::from_ymd_opt(2026, 1, 1).unwrap();
        t.add_assign(&DayRow {
            metric_date: d,
            billed_cents: 100,
            collected_scheme_cents: 10,
            collected_patient_cents: 20,
            credit_notes_cents: 0,
            claims_submitted: 1,
            claims_accepted: 0,
            claims_rejected: 0,
            new_patient_files: Some(2),
            new_dependants: None,
        });
        t.add_assign(&DayRow {
            metric_date: d,
            billed_cents: 50,
            collected_scheme_cents: 5,
            collected_patient_cents: 0,
            credit_notes_cents: 0,
            claims_submitted: 0,
            claims_accepted: 1,
            claims_rejected: 0,
            new_patient_files: Some(1),
            new_dependants: Some(3),
        });
        assert_eq!(t.billed_cents, 150);
        assert_eq!(t.collected_cents(), 35);
        assert_eq!(t.new_patient_files, Some(3));
        assert_eq!(t.new_dependants, Some(3));
    }

    #[test]
    fn icd10_chapters_cover_the_whole_alphabet() {
        assert_eq!(icd10_chapter("J06").0, "X");
        assert_eq!(icd10_chapter("C50").0, "II");
        assert_eq!(icd10_chapter("D48").0, "II");
        assert_eq!(icd10_chapter("D50").0, "III");
        assert_eq!(icd10_chapter("H10").0, "VII");
        assert_eq!(icd10_chapter("H60").0, "VIII");
        assert_eq!(icd10_chapter("Z00").0, "XXI");
    }
}
