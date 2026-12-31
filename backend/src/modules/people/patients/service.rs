use chrono::Utc;
use serde_json::json;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use super::{
    dto::{
        CreatePatientFileRequest, DeceasedRequest, FileSettings, MainMemberRef, MedicalAidSource,
        MovePatientRequest, MoveTarget, Party, PatientListItem, PatientPage, PatientResponse,
        PatientSearchRequest, PersonSource, SetStatusRequest, UpdatePatientRequest, mask_id_number,
    },
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult, on_unique},
        field_crypto::FieldKey,
        validation,
        ws::EventBus,
    },
    modules::{
        access::tenants::{self, dto::FileMode},
        people::{
            accounts::{
                self,
                dto::AccountResponse,
                service::{MAIN_MEMBER, Slot, check_file_rules, default_dependant_code},
            },
            memberships::{self, dto::NewMembership},
            persons,
        },
    },
};

const PATIENT_UNIQUES: &[(&str, &str)] = &[
    (
        "patients_dependant_code_uq",
        "Another patient on this account already has that dependant code",
    ),
    (
        "patients_person_uq",
        "This person is already a patient on this account",
    ),
];

#[derive(Clone)]
pub struct PatientsService {
    pool: PgPool,
    bus: EventBus,
    key: FieldKey,
}

impl PatientsService {
    pub fn new(pool: PgPool, bus: EventBus, key: FieldKey) -> Self {
        Self { pool, bus, key }
    }

    /// The patient list: one search box, paged on the server, ID numbers masked.
    pub async fn search(
        &self,
        actor: &TenantUser,
        req: PatientSearchRequest,
    ) -> AppResult<PatientPage> {
        let s = req.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let total = repo::search_count(&mut tx, actor.tenant_id, &s, &self.key).await?;
        let rows = if total == 0 {
            Vec::new()
        } else {
            repo::search_page(&mut tx, actor.tenant_id, &s, &self.key).await?
        };
        tx.commit().await?;
        let items = rows
            .into_iter()
            .map(|r| {
                let id_number = self
                    .key
                    .decrypt_optional(r.id_number_enc.as_deref(), r.id_number_nonce.as_deref())?;
                Ok(PatientListItem {
                    id_number_masked: id_number
                        .as_deref()
                        .map(|n| mask_id_number(r.id_type.as_deref(), n)),
                    main_member: match (
                        r.main_member_person_id,
                        r.main_member_first_name,
                        r.main_member_last_name,
                    ) {
                        (Some(person_id), Some(first_name), Some(last_name)) => {
                            Some(MainMemberRef {
                                person_id,
                                first_name,
                                last_name,
                            })
                        }
                        _ => None,
                    },
                    patient_id: r.patient_id,
                    person_id: r.person_id,
                    account_id: r.account_id,
                    account_no: r.account_no,
                    dependant_code: r.dependant_code,
                    status: r.status,
                    title: r.title,
                    first_name: r.first_name,
                    last_name: r.last_name,
                    date_of_birth: r.date_of_birth,
                    scheme_name: r.scheme_name,
                    plan_name: r.plan_name,
                    membership_number: r.membership_number,
                })
            })
            .collect::<AppResult<Vec<_>>>()?;
        Ok(PatientPage {
            items,
            total,
            page: s.page,
            page_size: s.page_size,
        })
    }

    /// Mark a patient active or inactive. Nothing is removed from the file.
    pub async fn set_status(
        &self,
        actor: &TenantUser,
        id: Uuid,
        req: SetStatusRequest,
    ) -> AppResult<PatientResponse> {
        let set = req.validate()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let reason = set.reason.map(|r| r.as_str());
        if !repo::set_status(&mut tx, t, id, set.status.as_str(), reason).await? {
            return Err(AppError::NotFound("patient"));
        }
        let patient = find(&mut tx, t, id).await?;
        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "patient.status_changed",
            "patient",
            id,
            json!({ "status": patient.status, "reason": reason }),
        )
        .await?;
        accounts::service::announce_files(&mut tx, &self.bus, t, [patient.account_id]).await?;
        tx.commit().await?;
        Ok(patient)
    }

    /// Record a person's death: every patient row still active for them
    /// (they can appear on more than one file) is marked inactive with
    /// reason "deceased", and the date is recorded against the person
    /// itself, since it's true everywhere they appear.
    pub async fn mark_deceased(
        &self,
        actor: &TenantUser,
        id: Uuid,
        req: DeceasedRequest,
    ) -> AppResult<PatientResponse> {
        let date_of_death = req.validate()?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let patient = find(&mut tx, t, id).await?;

        let person = persons::repository::find(&mut tx, t, patient.person_id)
            .await?
            .ok_or(AppError::NotFound("person"))?;
        if let Some(dob) = person.date_of_birth
            && date_of_death < dob
        {
            return Err(AppError::validation(
                "Date of death can't be before date of birth",
            ));
        }
        persons::repository::set_date_of_death(&mut tx, t, patient.person_id, date_of_death)
            .await?;

        let affected =
            persons::repository::active_patient_ids_for_person(&mut tx, t, patient.person_id)
                .await?;
        let mut account_ids = std::collections::BTreeSet::new();
        for patient_id in &affected {
            repo::set_status(&mut tx, t, *patient_id, "inactive", Some("deceased")).await?;
            let p = find(&mut tx, t, *patient_id).await?;
            account_ids.insert(p.account_id);
        }

        audit::record(
            &mut tx,
            t,
            actor.user_id,
            "person.deceased",
            "person",
            patient.person_id,
            json!({ "date_of_death": date_of_death, "patients_affected": affected.len() }),
        )
        .await?;
        accounts::service::announce_files(&mut tx, &self.bus, t, account_ids).await?;
        let result = find(&mut tx, t, id).await?;
        tx.commit().await?;
        Ok(result)
    }

    /// Move a patient to another file: an existing account (e.g. a child
    /// moving to the other parent's medical aid), or a brand new, private,
    /// single-patient account of their own (e.g. an adult dependant setting
    /// up on their own). Their history stays with them (same person_id) and
    /// past invoices stay on the account they were billed to, because
    /// invoices aren't touched — only the `patients` row moves. The old row
    /// is marked inactive, never removed.
    pub async fn move_patient(
        &self,
        actor: &TenantUser,
        id: Uuid,
        req: MovePatientRequest,
    ) -> AppResult<PatientResponse> {
        let move_ = req.validate()?;
        let t = actor.tenant_id;
        let by = actor.user_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        let patient = find(&mut tx, t, id).await?;
        if patient.dependant_code == MAIN_MEMBER {
            return Err(AppError::validation(
                "The file's principal can't be moved this way: change the guarantor or main member, or close the account, instead",
            ));
        }

        let (target_account_id, code) = match move_.target {
            MoveTarget::Existing(target_account_id) => {
                if target_account_id == patient.account_id {
                    return Err(AppError::validation("That patient is already on this file"));
                }
                let target = accounts::service::find_locked(&mut tx, t, target_account_id).await?;
                if target.status != "open" {
                    return Err(AppError::Conflict(
                        "Patients can't be added to a closed account".into(),
                    ));
                }
                let mut slots =
                    accounts::service::current_slots(&mut tx, t, target_account_id).await?;
                let principal = target.principal();
                let code = match move_.dependant_code {
                    Some(c) => c,
                    None => default_dependant_code(
                        patient.person_id,
                        principal,
                        target.membership_id.is_some(),
                        &slots,
                    )?,
                };
                slots.push(Slot {
                    person_id: patient.person_id,
                    dependant_code: code.clone(),
                });
                check_file_rules(
                    FileMode::from_db(&target.file_mode)?,
                    principal,
                    &slots,
                    true,
                )?;
                (target_account_id, code)
            }
            MoveTarget::NewFile => {
                let account_no = accounts::repository::next_account_no(&mut tx, t).await?;
                let (new_account_id, _mode) = accounts::repository::insert(
                    &mut tx,
                    t,
                    account_no,
                    patient.person_id,
                    None,
                    by,
                )
                .await?;
                (new_account_id, MAIN_MEMBER.to_string())
            }
        };

        let new_id = repo::insert(&mut tx, t, patient.person_id, target_account_id, &code, by)
            .await
            .map_err(on_unique(PATIENT_UNIQUES))?;
        repo::set_status(&mut tx, t, id, "inactive", Some("moved")).await?;

        audit::record(
            &mut tx,
            t,
            by,
            "patient.moved",
            "patient",
            new_id,
            json!({
                "person_id": patient.person_id,
                "from_account_id": patient.account_id,
                "to_account_id": target_account_id,
            }),
        )
        .await?;

        accounts::service::announce_files(
            &mut tx,
            &self.bus,
            t,
            [patient.account_id, target_account_id],
        )
        .await?;
        let moved = find(&mut tx, t, new_id).await?;
        tx.commit().await?;
        Ok(moved)
    }

    pub async fn settings(&self, actor: &TenantUser) -> AppResult<FileSettings> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let practice = tenants::repository::find(&mut tx, actor.tenant_id)
            .await?
            .ok_or(AppError::NotFound("practice"))?;
        tx.commit().await?;
        Ok(FileSettings {
            file_mode: practice.file_mode,
        })
    }

    pub async fn get_file(
        &self,
        actor: &TenantUser,
        account_id: Uuid,
    ) -> AppResult<AccountResponse> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let file = accounts::service::load_account(&mut tx, actor.tenant_id, account_id).await?;
        tx.commit().await?;
        Ok(file)
    }

    pub async fn get(&self, actor: &TenantUser, id: Uuid) -> AppResult<PatientResponse> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let patient = find(&mut tx, actor.tenant_id, id).await?;
        tx.commit().await?;
        Ok(patient)
    }

    pub async fn update(
        &self,
        actor: &TenantUser,
        id: Uuid,
        req: UpdatePatientRequest,
    ) -> AppResult<PatientResponse> {
        let code = validation::dependant_code(&req.dependant_code)?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        let patient = find(&mut tx, t, id).await?;
        let account = accounts::service::find_locked(&mut tx, t, patient.account_id).await?;
        let slots: Vec<Slot> = accounts::service::current_slots(&mut tx, t, patient.account_id)
            .await?
            .into_iter()
            .map(|mut s| {
                if s.person_id == patient.person_id {
                    s.dependant_code = code.clone();
                }
                s
            })
            .collect();
        check_file_rules(
            FileMode::from_db(&account.file_mode)?,
            account.principal(),
            &slots,
            false,
        )?;

        repo::update_code(&mut tx, t, id, &code)
            .await
            .map_err(on_unique(PATIENT_UNIQUES))?;
        accounts::service::announce_files(&mut tx, &self.bus, t, [patient.account_id]).await?;
        let patient = find(&mut tx, t, id).await?;
        tx.commit().await?;
        Ok(patient)
    }

    /// Open a new patient file in one transaction: create or reuse the
    /// people involved, the medical aid membership if any, a new account
    /// (stamped with the practice's file mode) and its patients.
    ///
    /// Under new-debtor-per-visit this is also how a returning patient's
    /// visit gets its new account: pass `{"existing": person_id}`.
    pub async fn create_file(
        &self,
        actor: &TenantUser,
        req: CreatePatientFileRequest,
    ) -> AppResult<AccountResponse> {
        let file = req.validate(Utc::now().date_naive())?;
        let t = actor.tenant_id;
        let by = actor.user_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        // 1. People
        let mut patient_ids = Vec::with_capacity(file.patients.len());
        for p in &file.patients {
            let id = match &p.person {
                PersonSource::Existing(id) => {
                    persons::service::ensure_exists(&mut tx, t, *id).await?;
                    *id
                }
                PersonSource::New(new) => {
                    persons::service::insert_person(&mut tx, t, new, by, &self.key)
                        .await?
                        .id
                }
            };
            patient_ids.push(id);
        }
        let guarantor = resolve_party(
            &mut tx,
            t,
            by,
            &file.guarantor,
            &patient_ids,
            None,
            &self.key,
        )
        .await?;

        // 2. Medical aid
        let (membership_id, principal) = match &file.medical_aid {
            None => (None, guarantor),
            Some(MedicalAidSource::Existing(id)) => {
                let m = memberships::service::load(&mut tx, t, *id).await?;
                (Some(m.id), m.main_member_person_id)
            }
            Some(MedicalAidSource::New(m)) => {
                let main = resolve_party(
                    &mut tx,
                    t,
                    by,
                    &m.main_member,
                    &patient_ids,
                    Some(guarantor),
                    &self.key,
                )
                .await?;
                let new = NewMembership {
                    scheme_id: m.scheme_id,
                    plan_id: m.plan_id,
                    membership_number: m.membership_number.clone(),
                    main_member_person_id: main,
                };
                (
                    Some(memberships::service::create_membership(&mut tx, t, &new, by).await?),
                    main,
                )
            }
        };

        // 3. Account — the database stamps the practice's current file mode.
        let account_no = accounts::repository::next_account_no(&mut tx, t).await?;
        let (account_id, mode) =
            accounts::repository::insert(&mut tx, t, account_no, guarantor, membership_id, by)
                .await?;
        let mode = FileMode::from_db(&mode)?;
        if let Some(mid) = membership_id {
            accounts::service::open_initial_membership_period(&mut tx, t, by, account_id, mid)
                .await?;
        }

        // 4. Patients, checked against the file-mode rules first.
        let mut slots: Vec<Slot> = Vec::with_capacity(patient_ids.len());
        for (p, person_id) in file.patients.iter().zip(&patient_ids) {
            let code = match &p.dependant_code {
                Some(c) => c.clone(),
                None => {
                    default_dependant_code(*person_id, principal, membership_id.is_some(), &slots)?
                }
            };
            slots.push(Slot {
                person_id: *person_id,
                dependant_code: code,
            });
        }
        check_file_rules(mode, principal, &slots, false)?;
        for s in &slots {
            repo::insert(&mut tx, t, s.person_id, account_id, &s.dependant_code, by)
                .await
                .map_err(on_unique(PATIENT_UNIQUES))?;
        }

        accounts::service::announce_files(&mut tx, &self.bus, t, [account_id]).await?;
        let account = accounts::service::load_account(&mut tx, t, account_id).await?;
        // Deferred constraint triggers re-validate the whole file here.
        tx.commit().await?;
        tracing::info!(account_id = %account_id, patients = slots.len(), mode = mode.as_str(), "patient file opened");
        Ok(account)
    }
}

async fn find(conn: &mut PgConnection, tenant_id: Uuid, id: Uuid) -> AppResult<PatientResponse> {
    repo::find(conn, tenant_id, id)
        .await?
        .ok_or(AppError::NotFound("patient"))
}

async fn resolve_party(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    by: Uuid,
    party: &Party,
    patient_ids: &[Uuid],
    guarantor: Option<Uuid>,
    key: &FieldKey,
) -> AppResult<Uuid> {
    match party {
        Party::Patient(i) => Ok(patient_ids[*i]),
        Party::Guarantor => {
            guarantor.ok_or_else(|| AppError::validation("guarantor is not known yet"))
        }
        Party::Existing(id) => {
            persons::service::ensure_exists(conn, tenant_id, *id).await?;
            Ok(*id)
        }
        Party::New(new) => Ok(
            persons::service::insert_person(conn, tenant_id, new, by, key)
                .await?
                .id,
        ),
    }
}
