use std::collections::HashSet;

use chrono::{NaiveDate, Utc};
use serde_json::json;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use super::{
    dto::{
        AccountResponse, AddPatientRequest, MedicalAidRef, MembershipHistoryEntry,
        NewPatientPerson, PersonRef, UpdateAccountRequest,
    },
    repository::{self as repo, AccountRow},
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
        field_crypto::FieldKey,
        ws::{Event, EventBus, EventKind},
    },
    modules::{
        access::tenants::dto::FileMode,
        people::{memberships, patients, persons},
    },
};

#[derive(Clone)]
pub struct AccountsService {
    pool: PgPool,
    bus: EventBus,
    key: FieldKey,
}

impl AccountsService {
    pub fn new(pool: PgPool, bus: EventBus, key: FieldKey) -> Self {
        Self { pool, bus, key }
    }

    pub async fn get(&self, actor: &TenantUser, id: Uuid) -> AppResult<AccountResponse> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let account = load_account(&mut tx, actor.tenant_id, id).await?;
        tx.commit().await?;
        Ok(account)
    }

    /// Change who pays, the medical aid, or open/closed status. The resulting
    /// file must still satisfy its file-mode rules (e.g. switching medical aid
    /// changes who the 00 patient must be).
    pub async fn update(
        &self,
        actor: &TenantUser,
        id: Uuid,
        mut req: UpdateAccountRequest,
    ) -> AppResult<AccountResponse> {
        req.check()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let account = find_locked(&mut tx, t, id).await?;

        if let Some(m) = req.new_membership.take() {
            let new = m.validate(account.principal())?;
            let created =
                memberships::service::create_membership(&mut tx, t, &new, actor.user_id).await?;
            req.membership_id = Some(Some(created));
        }

        if let Some(g) = req.guarantor_person_id {
            persons::service::ensure_exists(&mut tx, t, g).await?;
        }
        let guarantor = req
            .guarantor_person_id
            .unwrap_or(account.guarantor_person_id);
        let main_member = match req.membership_id {
            None => account.main_member_person_id,
            Some(None) => None,
            Some(Some(m)) => Some(
                memberships::service::load(&mut tx, t, m)
                    .await?
                    .main_member_person_id,
            ),
        };
        let principal = main_member.unwrap_or(guarantor);

        let slots = current_slots(&mut tx, t, id).await?;
        check_file_rules(
            FileMode::from_db(&account.file_mode)?,
            principal,
            &slots,
            false,
        )?;

        repo::update(
            &mut tx,
            t,
            id,
            req.guarantor_person_id,
            req.membership_id,
            req.status.map(|s| s.as_str()),
        )
        .await?;
        if let Some(new_membership_id) = req.membership_id {
            apply_membership_change(
                &mut tx,
                t,
                actor.user_id,
                id,
                new_membership_id,
                req.effective_date,
            )
            .await?;
        }
        announce_files(&mut tx, &self.bus, t, [id]).await?;
        let updated = load_account(&mut tx, t, id).await?;
        tx.commit().await?;
        Ok(updated)
    }

    /// Make `new_main_member` the file's main member (dependant code 00),
    /// swapping codes with whoever held it before. The membership's
    /// `main_member_person_id` is a fact about the membership itself, so
    /// this only works while no other account shares it — if one does, the
    /// swap could leave that other file's 00 out of step with the
    /// membership, which isn't supported here.
    pub async fn change_main_member(
        &self,
        actor: &TenantUser,
        id: Uuid,
        new_main_member: Uuid,
    ) -> AppResult<AccountResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let account = find_locked(&mut tx, t, id).await?;
        let membership_id = account.membership_id.ok_or_else(|| {
            AppError::validation("This file is private: there is no main member to change")
        })?;
        if account.main_member_person_id == Some(new_main_member) {
            return Err(AppError::validation(
                "That person is already the main member",
            ));
        }
        let sharing = repo::using_membership(&mut tx, t, membership_id).await?;
        if sharing.len() > 1 {
            return Err(AppError::Conflict(
                "This medical aid membership is shared by more than one file; changing the main member isn't supported here".into(),
            ));
        }

        let slots = current_slots(&mut tx, t, id).await?;
        let new_main_code = slots
            .iter()
            .find(|s| s.person_id == new_main_member)
            .ok_or_else(|| AppError::validation("That person isn't on this file"))?
            .dependant_code
            .clone();
        let old_main = slots
            .iter()
            .find(|s| s.dependant_code == MAIN_MEMBER)
            .map(|s| s.person_id);

        if let Some(old_main) = old_main {
            // patients_dependant_code_uq isn't deferred, so the two can't
            // swap directly: new_main_member steps onto a free code first,
            // old_main takes the code it's vacating, then new_main_member
            // moves onto 00 (which old_main has by then vacated).
            let temp_code = (1..=99)
                .map(|n| format!("{n:02}"))
                .find(|c| !slots.iter().any(|s| &s.dependant_code == c))
                .ok_or_else(|| {
                    AppError::validation(
                        "No free dependant code is available to use while swapping",
                    )
                })?;
            patients::repository::update_code_for_person(
                &mut tx,
                t,
                id,
                new_main_member,
                &temp_code,
            )
            .await?;
            patients::repository::update_code_for_person(&mut tx, t, id, old_main, &new_main_code)
                .await?;
        }
        patients::repository::update_code_for_person(&mut tx, t, id, new_main_member, MAIN_MEMBER)
            .await?;
        memberships::repository::update(
            &mut tx,
            t,
            membership_id,
            &memberships::dto::MembershipChanges {
                plan_id: None,
                membership_number: None,
                main_member_person_id: Some(new_main_member),
            },
        )
        .await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "membership.main_member_changed",
            "account",
            id,
            json!({ "old_main_member_person_id": old_main, "new_main_member_person_id": new_main_member }),
        )
        .await?;

        announce_files(&mut tx, &self.bus, t, [id]).await?;
        let updated = load_account(&mut tx, t, id).await?;
        tx.commit().await?;
        Ok(updated)
    }

    /// Every medical aid this account has had, newest first.
    pub async fn membership_history(
        &self,
        actor: &TenantUser,
        id: Uuid,
    ) -> AppResult<Vec<MembershipHistoryEntry>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        find(&mut tx, actor.tenant_id, id).await?; // 404 if the account doesn't exist
        let history = repo::membership_history(&mut tx, actor.tenant_id, id).await?;
        tx.commit().await?;
        Ok(history)
    }

    /// Add an existing or new person as a patient on an existing account.
    /// Only family-per-file accounts accept more than one patient. A new
    /// person is created in the same transaction, so a rejected add leaves
    /// nothing behind.
    pub async fn add_patient(
        &self,
        actor: &TenantUser,
        id: Uuid,
        req: AddPatientRequest,
    ) -> AppResult<AccountResponse> {
        let (person, code) = req.validate(Utc::now().date_naive())?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let account = find_locked(&mut tx, t, id).await?;
        if account.status != "open" {
            return Err(AppError::Conflict(
                "Patients can't be added to a closed account".into(),
            ));
        }
        let person_id = match person {
            NewPatientPerson::Existing(p) => {
                persons::service::ensure_exists(&mut tx, t, p).await?;
                p
            }
            NewPatientPerson::New(p) => {
                persons::service::insert_person(&mut tx, t, &p, actor.user_id, &self.key)
                    .await?
                    .id
            }
        };

        let mut slots = current_slots(&mut tx, t, id).await?;
        let principal = account.principal();
        let code = match code {
            Some(c) => c,
            None => default_dependant_code(
                person_id,
                principal,
                account.membership_id.is_some(),
                &slots,
            )?,
        };
        slots.push(Slot {
            person_id,
            dependant_code: code.clone(),
        });
        check_file_rules(
            FileMode::from_db(&account.file_mode)?,
            principal,
            &slots,
            true,
        )?;

        patients::repository::insert(&mut tx, t, person_id, id, &code, actor.user_id).await?;
        announce_files(&mut tx, &self.bus, t, [id]).await?;
        let updated = load_account(&mut tx, t, id).await?;
        tx.commit().await?;
        Ok(updated)
    }
}

// -----------------------------------------------------------------------------
// File-mode rules. Pure functions, mirrored by app.validate_account() in the
// database (which re-checks at COMMIT so nothing can bypass them).
// -----------------------------------------------------------------------------

/// A patient's place on an account.
#[derive(Clone)]
pub struct Slot {
    pub person_id: Uuid,
    pub dependant_code: String,
}

pub const MAIN_MEMBER: &str = "00";

/// Check the complete set of patients an account would have.
///
/// * The principal (medical aid main member, or guarantor if private) is
///   always 00, and only the principal may be 00.
/// * patient-per-file / new-debtor-per-visit: exactly one patient.
/// * family-per-file: exactly one 00 patient plus any dependants.
/// * new-debtor-per-visit: no adding patients to an existing account.
pub fn check_file_rules(
    mode: FileMode,
    principal: Uuid,
    slots: &[Slot],
    adding_to_existing: bool,
) -> AppResult<()> {
    if slots.is_empty() {
        return Err(AppError::validation("A file needs at least one patient"));
    }
    if adding_to_existing && mode == FileMode::DebtorPerVisit {
        return Err(AppError::Conflict(
            "This account was opened in new-debtor-per-visit mode: open a new account for each visit instead of adding patients".into(),
        ));
    }

    let mut persons = HashSet::new();
    let mut codes = HashSet::new();
    for s in slots {
        if !persons.insert(s.person_id) {
            return Err(AppError::validation(
                "The same person can't be a patient twice on one account",
            ));
        }
        if !codes.insert(s.dependant_code.as_str()) {
            return Err(AppError::validation(
                "Each patient on an account needs a different dependant code",
            ));
        }
        let is_main_code = s.dependant_code == MAIN_MEMBER;
        let is_principal = s.person_id == principal;
        if is_main_code && !is_principal {
            return Err(AppError::validation(
                "Dependant code 00 is reserved for the principal member (the medical aid main member, or the guarantor on a private account)",
            ));
        }
        if is_principal && !is_main_code {
            return Err(AppError::validation(
                "The principal member must have dependant code 00",
            ));
        }
    }

    match mode {
        FileMode::PatientPerFile | FileMode::DebtorPerVisit if slots.len() > 1 => {
            Err(AppError::Conflict(format!(
                "This account was opened in {} mode and can have only one patient",
                mode.label()
            )))
        }
        FileMode::FamilyPerFile if !codes.contains(MAIN_MEMBER) => Err(AppError::validation(
            "A family file must include the main member (dependant code 00) as a patient",
        )),
        _ => Ok(()),
    }
}

/// Dependant code to use when the caller didn't give one.
pub fn default_dependant_code(
    person_id: Uuid,
    principal: Uuid,
    has_medical_aid: bool,
    taken: &[Slot],
) -> AppResult<String> {
    if person_id == principal {
        return Ok(MAIN_MEMBER.into());
    }
    if has_medical_aid {
        return Err(AppError::validation(
            "dependant_code is required for medical aid dependants: use the code on the membership card",
        ));
    }
    (1..=99)
        .map(|n| format!("{n:02}"))
        .find(|c| !taken.iter().any(|s| &s.dependant_code == c))
        .ok_or_else(|| AppError::validation("No free dependant codes left on this account"))
}

// -----------------------------------------------------------------------------
// Helpers shared with the patients module
// -----------------------------------------------------------------------------

/// Tell open screens these files changed (delivered after COMMIT). Carries
/// account ids only.
pub async fn announce_files(
    conn: &mut PgConnection,
    bus: &EventBus,
    tenant_id: Uuid,
    account_ids: impl IntoIterator<Item = Uuid>,
) -> AppResult<()> {
    let mut seen = HashSet::new();
    for id in account_ids {
        if seen.insert(id) {
            bus.publish(
                conn,
                &Event::new(tenant_id, EventKind::PatientFileChanged, id).account(id),
            )
            .await?;
        }
    }
    Ok(())
}

/// Close the account's current membership period (if any) and open a new
/// one, recording the change in the audit log. Does nothing if the
/// membership isn't actually changing.
async fn apply_membership_change(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    actor_user_id: Uuid,
    account_id: Uuid,
    new_membership_id: Option<Uuid>,
    effective_date: Option<NaiveDate>,
) -> AppResult<()> {
    let current = repo::current_membership_period(conn, tenant_id, account_id).await?;
    if current.map(|(m, _)| m) == new_membership_id {
        return Ok(());
    }
    let valid_from = effective_date.unwrap_or_else(|| Utc::now().date_naive());
    if let Some((_, old_valid_from)) = current
        && valid_from < old_valid_from
    {
        return Err(AppError::validation(
            "The new medical aid's start date can't be before the current one's",
        ));
    }
    if let Some((_, old_valid_from)) = current {
        // Contiguous with the new period, except when both start the same
        // day (a same-day correction), where the old period just ends that
        // day too rather than being given a negative length.
        let valid_to = if valid_from > old_valid_from {
            valid_from.pred_opt().unwrap_or(old_valid_from)
        } else {
            old_valid_from
        };
        repo::close_current_membership_period(conn, tenant_id, account_id, valid_to).await?;
    }
    if let Some(mid) = new_membership_id {
        repo::start_membership_period(conn, tenant_id, account_id, mid, valid_from, actor_user_id)
            .await?;
    }
    audit::record(
        conn,
        tenant_id,
        actor_user_id,
        "membership.changed",
        "account",
        account_id,
        json!({
            "old_membership_id": current.map(|(m, _)| m),
            "new_membership_id": new_membership_id,
            "valid_from": valid_from,
        }),
    )
    .await?;
    Ok(())
}

/// Open the first membership period for a newly created account. Only for
/// `PatientsService::create_file`, which knows the account has no history
/// yet — everywhere else goes through `apply_membership_change`.
pub async fn open_initial_membership_period(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    actor_user_id: Uuid,
    account_id: Uuid,
    membership_id: Uuid,
) -> AppResult<()> {
    repo::start_membership_period(
        conn,
        tenant_id,
        account_id,
        membership_id,
        Utc::now().date_naive(),
        actor_user_id,
    )
    .await?;
    Ok(())
}

async fn find(conn: &mut PgConnection, tenant_id: Uuid, id: Uuid) -> AppResult<AccountRow> {
    repo::find(conn, tenant_id, id)
        .await?
        .ok_or(AppError::NotFound("account"))
}

pub async fn find_locked(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> AppResult<AccountRow> {
    if !repo::lock(conn, tenant_id, id).await? {
        return Err(AppError::NotFound("account"));
    }
    find(conn, tenant_id, id).await
}

pub async fn current_slots(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    account_id: Uuid,
) -> AppResult<Vec<Slot>> {
    Ok(repo::patients(conn, tenant_id, account_id)
        .await?
        .into_iter()
        .map(|p| Slot {
            person_id: p.person_id,
            dependant_code: p.dependant_code,
        })
        .collect())
}

pub async fn load_account(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> AppResult<AccountResponse> {
    let row = find(conn, tenant_id, id).await?;
    let patients = repo::patients(conn, tenant_id, id).await?;
    let medical_aid = match (
        row.membership_id,
        row.scheme_name,
        row.plan_name,
        row.membership_number,
        row.main_member_person_id,
    ) {
        (
            Some(membership_id),
            Some(scheme_name),
            Some(plan_name),
            Some(membership_number),
            Some(main),
        ) => Some(MedicalAidRef {
            membership_id,
            scheme_name,
            plan_name,
            membership_number,
            main_member_person_id: main,
        }),
        _ => None,
    };
    Ok(AccountResponse {
        id: row.id,
        account_no: row.account_no,
        file_mode: row.file_mode,
        status: row.status,
        guarantor: PersonRef {
            id: row.guarantor_person_id,
            first_name: row.guarantor_first_name,
            last_name: row.guarantor_last_name,
        },
        medical_aid,
        patients,
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id(n: u128) -> Uuid {
        Uuid::from_u128(n)
    }

    fn slot(person: u128, code: &str) -> Slot {
        Slot {
            person_id: id(person),
            dependant_code: code.into(),
        }
    }

    const P: u128 = 1; // principal

    #[test]
    fn single_patient_modes_allow_exactly_one() {
        for mode in [FileMode::PatientPerFile, FileMode::DebtorPerVisit] {
            assert!(check_file_rules(mode, id(P), &[slot(2, "01")], false).is_ok());
            assert!(check_file_rules(mode, id(P), &[slot(P, "00"), slot(2, "01")], false).is_err());
        }
    }

    #[test]
    fn single_patient_file_need_not_include_main_member() {
        // A dependant can have their own file under patient-per-file.
        assert!(check_file_rules(FileMode::PatientPerFile, id(P), &[slot(3, "03")], false).is_ok());
    }

    #[test]
    fn family_needs_exactly_one_main_member() {
        let m = FileMode::FamilyPerFile;
        assert!(
            check_file_rules(
                m,
                id(P),
                &[slot(P, "00"), slot(2, "01"), slot(3, "02")],
                false
            )
            .is_ok()
        );
        assert!(check_file_rules(m, id(P), &[slot(2, "01")], false).is_err());
    }

    #[test]
    fn code_00_only_for_principal() {
        let m = FileMode::FamilyPerFile;
        assert!(check_file_rules(m, id(P), &[slot(2, "00")], false).is_err());
        assert!(check_file_rules(m, id(P), &[slot(P, "01")], false).is_err());
    }

    #[test]
    fn no_duplicates() {
        let m = FileMode::FamilyPerFile;
        assert!(
            check_file_rules(
                m,
                id(P),
                &[slot(P, "00"), slot(2, "01"), slot(3, "01")],
                false
            )
            .is_err()
        );
        assert!(
            check_file_rules(
                m,
                id(P),
                &[slot(P, "00"), slot(2, "01"), slot(2, "02")],
                false
            )
            .is_err()
        );
    }

    #[test]
    fn debtor_per_visit_never_adds_to_existing() {
        assert!(check_file_rules(FileMode::DebtorPerVisit, id(P), &[slot(2, "01")], true).is_err());
        assert!(
            check_file_rules(
                FileMode::FamilyPerFile,
                id(P),
                &[slot(P, "00"), slot(2, "01")],
                true
            )
            .is_ok()
        );
    }

    #[test]
    fn default_codes() {
        assert_eq!(
            default_dependant_code(id(P), id(P), true, &[]).unwrap(),
            "00"
        );
        assert!(default_dependant_code(id(2), id(P), true, &[]).is_err());
        let taken = [slot(P, "00"), slot(2, "01")];
        assert_eq!(
            default_dependant_code(id(3), id(P), false, &taken).unwrap(),
            "02"
        );
    }
}

/// Exhaustive file-mode matrix. Mirrors app.validate_account() in
/// migrations/0002 — if you change one, change the other.
#[cfg(test)]
mod rule_matrix {
    use super::*;

    const ALL_MODES: [FileMode; 3] = [
        FileMode::PatientPerFile,
        FileMode::FamilyPerFile,
        FileMode::DebtorPerVisit,
    ];
    const PRINCIPAL: u128 = 1;

    fn id(n: u128) -> Uuid {
        Uuid::from_u128(n)
    }

    fn slots(spec: &[(u128, &str)]) -> Vec<Slot> {
        spec.iter()
            .map(|(p, c)| Slot {
                person_id: id(*p),
                dependant_code: (*c).into(),
            })
            .collect()
    }

    fn ok(mode: FileMode, spec: &[(u128, &str)], adding: bool) -> bool {
        check_file_rules(mode, id(PRINCIPAL), &slots(spec), adding).is_ok()
    }

    #[test]
    fn empty_file_is_never_valid() {
        for m in ALL_MODES {
            assert!(!ok(m, &[], false), "{m:?}");
        }
    }

    #[test]
    fn principal_alone_is_valid_in_every_mode() {
        for m in ALL_MODES {
            assert!(ok(m, &[(PRINCIPAL, "00")], false), "{m:?}");
        }
    }

    #[test]
    fn principal_and_dependants() {
        let family = [(PRINCIPAL, "00"), (2, "01"), (3, "02"), (4, "07")];
        assert!(ok(FileMode::FamilyPerFile, &family, false));
        assert!(!ok(FileMode::PatientPerFile, &family, false));
        assert!(!ok(FileMode::DebtorPerVisit, &family, false));
    }

    #[test]
    fn lone_dependant_is_valid_only_in_single_patient_modes() {
        assert!(ok(FileMode::PatientPerFile, &[(2, "01")], false));
        assert!(ok(FileMode::DebtorPerVisit, &[(2, "01")], false));
        assert!(!ok(FileMode::FamilyPerFile, &[(2, "01")], false));
    }

    #[test]
    fn code_00_belongs_to_the_principal_in_every_mode() {
        for m in ALL_MODES {
            assert!(!ok(m, &[(2, "00")], false), "non-principal as 00 in {m:?}");
            assert!(
                !ok(m, &[(PRINCIPAL, "03")], false),
                "principal not 00 in {m:?}"
            );
        }
    }

    #[test]
    fn adding_to_existing_accounts() {
        assert!(ok(
            FileMode::FamilyPerFile,
            &[(PRINCIPAL, "00"), (2, "01")],
            true
        ));
        assert!(
            !ok(
                FileMode::PatientPerFile,
                &[(PRINCIPAL, "00"), (2, "01")],
                true
            ),
            "second patient"
        );
        assert!(
            !ok(FileMode::DebtorPerVisit, &[(PRINCIPAL, "00")], true),
            "never add to a visit account"
        );
    }

    #[test]
    fn edits_on_existing_debtor_accounts_are_allowed() {
        // Renumbering a patient isn't "adding".
        assert!(ok(FileMode::DebtorPerVisit, &[(2, "04")], false));
    }

    #[test]
    fn duplicates_rejected_in_every_mode() {
        for m in ALL_MODES {
            assert!(!ok(m, &[(2, "01"), (2, "02")], false), "{m:?}");
            assert!(!ok(m, &[(2, "01"), (3, "01")], false), "{m:?}");
        }
    }

    #[test]
    fn error_kinds_guide_the_client() {
        let conflict = check_file_rules(
            FileMode::PatientPerFile,
            id(PRINCIPAL),
            &slots(&[(PRINCIPAL, "00"), (2, "01")]),
            false,
        );
        assert!(
            matches!(conflict, Err(AppError::Conflict(ref m)) if m.contains("patient per file"))
        );
        let visit = check_file_rules(
            FileMode::DebtorPerVisit,
            id(PRINCIPAL),
            &slots(&[(2, "01")]),
            true,
        );
        assert!(
            matches!(visit, Err(AppError::Conflict(ref m)) if m.contains("new account for each visit"))
        );
        let family = check_file_rules(
            FileMode::FamilyPerFile,
            id(PRINCIPAL),
            &slots(&[(2, "01")]),
            false,
        );
        assert!(matches!(family, Err(AppError::Validation(ref m)) if m.contains("main member")));
    }

    #[test]
    fn default_codes_fill_gaps_and_run_out() {
        let taken = slots(&[(PRINCIPAL, "00"), (2, "02"), (3, "03")]);
        assert_eq!(
            default_dependant_code(id(9), id(PRINCIPAL), false, &taken).unwrap(),
            "01"
        );
        let full: Vec<Slot> = (0..=99)
            .map(|n| Slot {
                person_id: id(100 + n),
                dependant_code: format!("{n:02}"),
            })
            .collect();
        assert!(default_dependant_code(id(9), id(PRINCIPAL), false, &full).is_err());
    }

    #[test]
    fn principal_defaults_to_00_even_on_medical_aid() {
        assert_eq!(
            default_dependant_code(id(PRINCIPAL), id(PRINCIPAL), true, &[]).unwrap(),
            MAIN_MEMBER
        );
    }

    #[test]
    fn principal_is_main_member_or_guarantor() {
        let row = |main: Option<Uuid>| repo::AccountRow {
            id: id(50),
            account_no: 1,
            file_mode: "patient_per_file".into(),
            status: "open".into(),
            guarantor_person_id: id(2),
            guarantor_first_name: String::new(),
            guarantor_last_name: String::new(),
            membership_id: main.map(|_| id(60)),
            scheme_name: None,
            plan_name: None,
            membership_number: None,
            main_member_person_id: main,
            created_at: chrono::Utc::now(),
            updated_at: chrono::Utc::now(),
        };
        assert_eq!(row(None).principal(), id(2), "private: guarantor");
        assert_eq!(
            row(Some(id(3))).principal(),
            id(3),
            "medical aid: main member"
        );
    }
}
