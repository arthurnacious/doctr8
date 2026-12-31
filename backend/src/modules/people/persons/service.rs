use std::collections::HashSet;

use chrono::Utc;
use serde_json::json;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use super::{
    dto::{
        DuplicateCandidate, DuplicateGroup, MergePeopleRequest, NewPerson, PersonFile, PersonInput,
        PersonResponse, PersonSummary, SearchPersonsRequest,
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
        ws::EventBus,
    },
    modules::people::accounts,
};

const PERSON_UNIQUES: &[(&str, &str)] = &[(
    "persons_identity_uq",
    "A person with this identity document already exists in this practice",
)];

#[derive(Clone)]
pub struct PersonsService {
    pool: PgPool,
    bus: EventBus,
    key: FieldKey,
}

impl PersonsService {
    pub fn new(pool: PgPool, bus: EventBus, key: FieldKey) -> Self {
        Self { pool, bus, key }
    }

    pub async fn create(
        &self,
        actor: &TenantUser,
        input: PersonInput,
    ) -> AppResult<PersonResponse> {
        let new = input.validate(Utc::now().date_naive())?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let person =
            insert_person(&mut tx, actor.tenant_id, &new, actor.user_id, &self.key).await?;
        tx.commit().await?;
        Ok(person)
    }

    pub async fn get(&self, actor: &TenantUser, id: Uuid) -> AppResult<PersonResponse> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let mut person = repo::find(&mut tx, actor.tenant_id, id)
            .await?
            .ok_or(AppError::NotFound("person"))?;
        tx.commit().await?;
        person.decrypt_id_number(&self.key)?;
        Ok(person)
    }

    pub async fn replace(
        &self,
        actor: &TenantUser,
        id: Uuid,
        input: PersonInput,
    ) -> AppResult<PersonResponse> {
        let new = input.validate(Utc::now().date_naive())?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let existing = repo::find(&mut tx, actor.tenant_id, id)
            .await?
            .ok_or(AppError::NotFound("person"))?;
        if let Some(into) = existing.merged_into_person_id {
            return Err(AppError::Conflict(format!(
                "This record was merged into another; edit {into} instead"
            )));
        }
        if existing.processing_restricted_at.is_some() {
            return Err(AppError::Conflict(
                "A deletion request restricts processing of this record".into(),
            ));
        }
        let mut person = repo::replace(&mut tx, actor.tenant_id, id, &new, &self.key)
            .await
            .map_err(on_unique(PERSON_UNIQUES))?
            .ok_or(AppError::NotFound("person"))?;
        let files = accounts::repository::involving_person(&mut tx, actor.tenant_id, id).await?;
        accounts::service::announce_files(&mut tx, &self.bus, actor.tenant_id, files).await?;
        tx.commit().await?;
        person.decrypt_id_number(&self.key)?;
        Ok(person)
    }

    pub async fn search(
        &self,
        actor: &TenantUser,
        req: SearchPersonsRequest,
    ) -> AppResult<Vec<PersonSummary>> {
        let terms = req.validate()?;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let found = repo::search(&mut tx, actor.tenant_id, &terms, &self.key).await?;
        tx.commit().await?;
        Ok(found)
    }

    pub async fn files(&self, actor: &TenantUser, id: Uuid) -> AppResult<Vec<PersonFile>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        if !repo::exists(&mut tx, actor.tenant_id, id).await? {
            return Err(AppError::NotFound("person"));
        }
        let files = repo::files(&mut tx, actor.tenant_id, id).await?;
        tx.commit().await?;
        Ok(files)
    }

    /// People that look like the same person twice: same ID number, or same
    /// name and date of birth. Already-merged people never show up.
    pub async fn duplicates(&self, actor: &TenantUser) -> AppResult<Vec<DuplicateGroup>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let mut by_id = repo::duplicates_by_id_number(&mut tx, actor.tenant_id).await?;
        let by_name = repo::duplicates_by_name_and_dob(&mut tx, actor.tenant_id).await?;
        tx.commit().await?;
        for c in &mut by_id {
            c.decrypt_id_number(&self.key)?;
        }

        let mut groups = group_adjacent(by_id, "same_id_number", |c| {
            c.id_number.clone().unwrap_or_default()
        });
        groups.extend(group_adjacent(by_name, "same_name_and_dob", |c| {
            format!(
                "{}|{}|{:?}",
                c.first_name.to_lowercase(),
                c.last_name.to_lowercase(),
                c.date_of_birth
            )
        }));
        Ok(groups)
    }

    /// Merge one or more duplicates into `keep_person_id`, which survives
    /// with `fields` as its final demographics. Every patient row, guaranteed
    /// account and membership the duplicates touch is repointed to it; the
    /// duplicates' own rows stay, marked as merged, never deleted.
    pub async fn merge(
        &self,
        actor: &TenantUser,
        req: MergePeopleRequest,
    ) -> AppResult<PersonResponse> {
        let merge_req = req.validate(Utc::now().date_naive())?;
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        let keep = repo::find_locked(&mut tx, t, merge_req.keep_person_id)
            .await?
            .ok_or(AppError::NotFound("person"))?;
        if keep.merged_into_person_id.is_some() {
            return Err(AppError::Conflict(
                "That record has itself been merged into another; open the surviving record instead".into(),
            ));
        }

        let mut affected: HashSet<Uuid> =
            accounts::repository::involving_person(&mut tx, t, merge_req.keep_person_id)
                .await?
                .into_iter()
                .collect();

        for dup_id in &merge_req.merge_person_ids {
            let dup = repo::find_locked(&mut tx, t, *dup_id)
                .await?
                .ok_or(AppError::NotFound("person"))?;
            if dup.merged_into_person_id.is_some() {
                return Err(AppError::Conflict(
                    "One of those records has already been merged".into(),
                ));
            }

            let keep_files = repo::files(&mut tx, t, merge_req.keep_person_id).await?;
            let keep_accounts: HashSet<Uuid> = keep_files.iter().map(|f| f.account_id).collect();
            if let Some(clash) = repo::files(&mut tx, t, *dup_id)
                .await?
                .into_iter()
                .find(|f| keep_accounts.contains(&f.account_id))
            {
                return Err(AppError::Conflict(format!(
                    "Both records already have a patient row on file {}; resolve that first",
                    clash.account_no
                )));
            }

            affected.extend(accounts::repository::involving_person(&mut tx, t, *dup_id).await?);
            repo::repoint(&mut tx, t, *dup_id, merge_req.keep_person_id).await?;
            repo::mark_merged(&mut tx, t, *dup_id, merge_req.keep_person_id).await?;
            audit::record(
                &mut tx,
                t,
                actor.user_id,
                "person.merged",
                "person",
                merge_req.keep_person_id,
                json!({ "merged_person_id": dup_id }),
            )
            .await?;
        }

        let mut merged = repo::replace(
            &mut tx,
            t,
            merge_req.keep_person_id,
            &merge_req.fields,
            &self.key,
        )
        .await
        .map_err(on_unique(PERSON_UNIQUES))?
        .ok_or(AppError::NotFound("person"))?;
        accounts::service::announce_files(&mut tx, &self.bus, t, affected).await?;
        tx.commit().await?;
        merged.decrypt_id_number(&self.key)?;
        Ok(merged)
    }
}

/// Fold adjacent rows sharing the same key into groups (the queries already
/// order by that key, so matches are always next to each other).
fn group_adjacent(
    rows: Vec<DuplicateCandidate>,
    reason: &'static str,
    key: impl Fn(&DuplicateCandidate) -> String,
) -> Vec<DuplicateGroup> {
    let mut groups: Vec<DuplicateGroup> = Vec::new();
    let mut last_key: Option<String> = None;
    for row in rows {
        let k = key(&row);
        if last_key.as_deref() != Some(k.as_str()) {
            groups.push(DuplicateGroup {
                reason,
                people: Vec::new(),
            });
            last_key = Some(k);
        }
        groups.last_mut().expect("just pushed").people.push(row);
    }
    groups
}

/// Insert a person inside an existing transaction (also used when opening a
/// patient file in one step).
pub async fn insert_person(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    new: &NewPerson,
    created_by: Uuid,
    key: &FieldKey,
) -> AppResult<PersonResponse> {
    let mut person = repo::insert(conn, tenant_id, new, created_by, key)
        .await
        .map_err(on_unique(PERSON_UNIQUES))?;
    person.decrypt_id_number(key)?;
    Ok(person)
}

/// 404 unless the person exists in this practice.
pub async fn ensure_exists(conn: &mut PgConnection, tenant_id: Uuid, id: Uuid) -> AppResult<()> {
    if repo::exists(conn, tenant_id, id).await? {
        Ok(())
    } else {
        Err(AppError::NotFound("person"))
    }
}
