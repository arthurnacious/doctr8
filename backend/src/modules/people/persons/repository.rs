use chrono::NaiveDate;
use sqlx::PgConnection;
use uuid::Uuid;

use super::dto::{
    DuplicateCandidate, NewPerson, PersonFile, PersonResponse, PersonSummary, SearchTerms,
};
use crate::common::field_crypto::FieldKey;

const COLUMNS: &str =
    "id, title, first_name, last_name, preferred_name, date_of_birth, date_of_death, sex,
    id_type, id_number_enc, id_number_nonce, id_country, email::text AS email, mobile, home_phone,
    address_line1, address_line2, suburb, city, postal_code, merged_into_person_id,
    processing_restricted_at, created_at, updated_at";

/// `id_number` encrypted, plus the keyed hash it's searched and
/// deduplicated by — all three `None` when the person has none.
struct EncryptedId {
    ciphertext: Option<Vec<u8>>,
    nonce: Option<Vec<u8>>,
    hash: Option<Vec<u8>>,
}

fn encrypt_id(key: &FieldKey, id_number: &Option<String>) -> EncryptedId {
    match id_number {
        Some(n) => {
            let (ciphertext, nonce) = key.encrypt(n);
            EncryptedId {
                ciphertext: Some(ciphertext),
                nonce: Some(nonce),
                hash: Some(key.keyed_hash(n)),
            }
        }
        None => EncryptedId {
            ciphertext: None,
            nonce: None,
            hash: None,
        },
    }
}

pub async fn insert(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    p: &NewPerson,
    created_by: Uuid,
    key: &FieldKey,
) -> Result<PersonResponse, sqlx::Error> {
    let EncryptedId {
        ciphertext: enc,
        nonce,
        hash,
    } = encrypt_id(key, &p.id_number);
    sqlx::query_as(&format!(
        "INSERT INTO persons (tenant_id, title, first_name, last_name, preferred_name, date_of_birth, sex,
                              id_type, id_number_enc, id_number_nonce, id_number_hash, id_country, email, mobile, home_phone,
                              address_line1, address_line2, suburb, city, postal_code, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::citext, $14, $15, $16, $17, $18, $19, $20, $21)
         RETURNING {COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(&p.title)
    .bind(&p.first_name)
    .bind(&p.last_name)
    .bind(&p.preferred_name)
    .bind(p.date_of_birth)
    .bind(p.sex)
    .bind(p.id_type)
    .bind(enc)
    .bind(nonce)
    .bind(hash)
    .bind(&p.id_country)
    .bind(&p.email)
    .bind(&p.mobile)
    .bind(&p.home_phone)
    .bind(&p.address_line1)
    .bind(&p.address_line2)
    .bind(&p.suburb)
    .bind(&p.city)
    .bind(&p.postal_code)
    .bind(created_by)
    .fetch_one(conn)
    .await
}

pub async fn replace(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    p: &NewPerson,
    key: &FieldKey,
) -> Result<Option<PersonResponse>, sqlx::Error> {
    let EncryptedId {
        ciphertext: enc,
        nonce,
        hash,
    } = encrypt_id(key, &p.id_number);
    sqlx::query_as(&format!(
        "UPDATE persons
            SET title = $3, first_name = $4, last_name = $5, preferred_name = $6, date_of_birth = $7,
                sex = $8, id_type = $9, id_number_enc = $10, id_number_nonce = $11, id_number_hash = $12,
                id_country = $13, email = $14::citext,
                mobile = $15, home_phone = $16, address_line1 = $17, address_line2 = $18,
                suburb = $19, city = $20, postal_code = $21
          WHERE tenant_id = $1 AND id = $2
      RETURNING {COLUMNS}"
    ))
    .bind(tenant_id)
    .bind(id)
    .bind(&p.title)
    .bind(&p.first_name)
    .bind(&p.last_name)
    .bind(&p.preferred_name)
    .bind(p.date_of_birth)
    .bind(p.sex)
    .bind(p.id_type)
    .bind(enc)
    .bind(nonce)
    .bind(hash)
    .bind(&p.id_country)
    .bind(&p.email)
    .bind(&p.mobile)
    .bind(&p.home_phone)
    .bind(&p.address_line1)
    .bind(&p.address_line2)
    .bind(&p.suburb)
    .bind(&p.city)
    .bind(&p.postal_code)
    .fetch_optional(conn)
    .await
}

pub async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<PersonResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM persons WHERE tenant_id = $1 AND id = $2"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

pub async fn exists(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM persons WHERE tenant_id = $1 AND id = $2)")
        .bind(tenant_id)
        .bind(id)
        .fetch_one(conn)
        .await
}

pub async fn search(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    t: &SearchTerms,
    key: &FieldKey,
) -> Result<Vec<PersonSummary>, sqlx::Error> {
    let id_hash = t.id_number.as_deref().map(|n| key.keyed_hash(n));
    sqlx::query_as(
        r"SELECT p.id, p.title, p.first_name, p.last_name, p.preferred_name, p.date_of_birth
            FROM persons p
           WHERE p.tenant_id = $1
             AND p.merged_into_person_id IS NULL
             AND (
                  ($2::bytea IS NOT NULL AND p.id_number_hash = $2)
               OR ($3::bigint IS NOT NULL AND EXISTS (
                     SELECT 1 FROM patients pt
                       JOIN accounts a ON a.tenant_id = pt.tenant_id AND a.id = pt.account_id
                      WHERE pt.tenant_id = p.tenant_id AND pt.person_id = p.id AND a.account_no = $3))
               OR ($7::text IS NOT NULL AND EXISTS (
                     SELECT 1 FROM patients pt
                       JOIN accounts a ON a.tenant_id = pt.tenant_id AND a.id = pt.account_id
                       JOIN medical_aid_memberships m ON m.tenant_id = a.tenant_id AND m.id = a.membership_id
                      WHERE pt.tenant_id = p.tenant_id AND pt.person_id = p.id AND m.membership_number = $7))
               OR ($4::text IS NOT NULL AND $5::text IS NULL AND (
                     lower(p.last_name) LIKE $4 || '%'
                  OR lower(p.first_name) LIKE $4 || '%'
                  OR lower(coalesce(p.preferred_name, '')) LIKE $4 || '%'))
               OR ($4::text IS NOT NULL AND $5::text IS NOT NULL AND (
                     (lower(p.last_name) LIKE $4 || '%'
                      AND (lower(p.first_name) LIKE $5 || '%' OR lower(coalesce(p.preferred_name, '')) LIKE $5 || '%'))
                  OR (lower(p.first_name) LIKE $4 || '%' AND lower(p.last_name) LIKE $5 || '%')))
             )
           ORDER BY lower(p.last_name), lower(p.first_name), p.id
           LIMIT $6",
    )
    .bind(tenant_id)
    .bind(id_hash)
    .bind(t.account_no)
    .bind(&t.name_a)
    .bind(&t.name_b)
    .bind(t.limit)
    .bind(&t.membership_number)
    .fetch_all(conn)
    .await
}

pub async fn files(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
) -> Result<Vec<PersonFile>, sqlx::Error> {
    sqlx::query_as(
        "SELECT pt.id AS patient_id, a.id AS account_id, a.account_no, pt.dependant_code,
                a.status AS account_status, a.file_mode,
                s.name AS scheme_name, pl.name AS plan_name, m.membership_number,
                a.created_at AS opened_at
           FROM patients pt
           JOIN accounts a ON a.tenant_id = pt.tenant_id AND a.id = pt.account_id
           LEFT JOIN medical_aid_memberships m ON m.tenant_id = a.tenant_id AND m.id = a.membership_id
           LEFT JOIN medical_schemes s ON s.id = m.scheme_id
           LEFT JOIN medical_scheme_plans pl ON pl.id = m.plan_id
          WHERE pt.tenant_id = $1 AND pt.person_id = $2
          ORDER BY a.created_at DESC",
    )
    .bind(tenant_id)
    .bind(person_id)
    .fetch_all(conn)
    .await
}

// -----------------------------------------------------------------------------
// Finding and merging duplicates
// -----------------------------------------------------------------------------

pub async fn find_locked(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<Option<PersonResponse>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {COLUMNS} FROM persons WHERE tenant_id = $1 AND id = $2 FOR UPDATE"
    ))
    .bind(tenant_id)
    .bind(id)
    .fetch_optional(conn)
    .await
}

const DUPLICATE_COLUMNS: &str = "p.id, p.title, p.first_name, p.last_name, p.preferred_name, p.date_of_birth,
    p.id_number_enc, p.id_number_nonce,
    (SELECT count(*) FROM patients pt WHERE pt.tenant_id = p.tenant_id AND pt.person_id = p.id) AS files_count";

/// People sharing a non-null ID number, grouped (adjacent) by that number
/// (compared by its keyed hash — the plaintext is never read by SQL).
pub async fn duplicates_by_id_number(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<DuplicateCandidate>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {DUPLICATE_COLUMNS}
           FROM persons p
          WHERE p.tenant_id = $1 AND p.merged_into_person_id IS NULL AND p.id_number_hash IS NOT NULL
            AND p.id_number_hash IN (
                  SELECT id_number_hash FROM persons
                   WHERE tenant_id = $1 AND merged_into_person_id IS NULL AND id_number_hash IS NOT NULL
                   GROUP BY id_number_hash HAVING count(*) > 1)
          ORDER BY p.id_number_hash, lower(p.last_name), lower(p.first_name)"
    ))
    .bind(tenant_id)
    .fetch_all(conn)
    .await
}

/// People sharing a name and date of birth, grouped (adjacent) by that pair.
pub async fn duplicates_by_name_and_dob(
    conn: &mut PgConnection,
    tenant_id: Uuid,
) -> Result<Vec<DuplicateCandidate>, sqlx::Error> {
    sqlx::query_as(&format!(
        "SELECT {DUPLICATE_COLUMNS}
           FROM persons p
          WHERE p.tenant_id = $1 AND p.merged_into_person_id IS NULL AND p.date_of_birth IS NOT NULL
            AND (lower(p.first_name), lower(p.last_name), p.date_of_birth) IN (
                  SELECT lower(first_name), lower(last_name), date_of_birth FROM persons
                   WHERE tenant_id = $1 AND merged_into_person_id IS NULL AND date_of_birth IS NOT NULL
                   GROUP BY lower(first_name), lower(last_name), date_of_birth HAVING count(*) > 1)
          ORDER BY lower(p.last_name), lower(p.first_name), p.date_of_birth"
    ))
    .bind(tenant_id)
    .fetch_all(conn)
    .await
}

/// Repoint every live reference to `from` (patient rows, guaranteed
/// accounts, memberships it's the main member of) onto `to`.
pub async fn repoint(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    from: Uuid,
    to: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE patients SET person_id = $3 WHERE tenant_id = $1 AND person_id = $2")
        .bind(tenant_id)
        .bind(from)
        .bind(to)
        .execute(&mut *conn)
        .await?;
    sqlx::query("UPDATE accounts SET guarantor_person_id = $3 WHERE tenant_id = $1 AND guarantor_person_id = $2")
        .bind(tenant_id)
        .bind(from)
        .bind(to)
        .execute(&mut *conn)
        .await?;
    sqlx::query("UPDATE medical_aid_memberships SET main_member_person_id = $3 WHERE tenant_id = $1 AND main_member_person_id = $2")
        .bind(tenant_id)
        .bind(from)
        .bind(to)
        .execute(&mut *conn)
        .await?;
    sqlx::query("UPDATE documents SET person_id = $3 WHERE tenant_id = $1 AND person_id = $2")
        .bind(tenant_id)
        .bind(from)
        .bind(to)
        .execute(&mut *conn)
        .await?;
    sqlx::query(
        "UPDATE consent_records SET person_id = $3 WHERE tenant_id = $1 AND person_id = $2",
    )
    .bind(tenant_id)
    .bind(from)
    .bind(to)
    .execute(conn)
    .await?;
    Ok(())
}

pub async fn mark_merged(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    into: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("UPDATE persons SET merged_into_person_id = $3 WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .bind(into)
        .execute(conn)
        .await?;
    Ok(())
}

/// Records the fact against the person: true everywhere they appear, not
/// just on one file. Never cleared once set.
pub async fn set_date_of_death(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
    date_of_death: NaiveDate,
) -> Result<bool, sqlx::Error> {
    let r = sqlx::query("UPDATE persons SET date_of_death = $3 WHERE tenant_id = $1 AND id = $2")
        .bind(tenant_id)
        .bind(id)
        .bind(date_of_death)
        .execute(conn)
        .await?;
    Ok(r.rows_affected() == 1)
}

/// Sets the processing-restriction flag once, keeping the earliest
/// timestamp if called again (a second deletion request doesn't reset it).
pub async fn restrict_processing(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "UPDATE persons SET processing_restricted_at = now()
          WHERE tenant_id = $1 AND id = $2 AND processing_restricted_at IS NULL",
    )
    .bind(tenant_id)
    .bind(id)
    .execute(conn)
    .await?;
    Ok(())
}

/// Cheap check for write paths that don't otherwise load a `PersonResponse`
/// (e.g. starting an encounter), so they don't pay for a key/decrypt they
/// don't need just to read this one flag.
pub async fn is_processing_restricted(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT processing_restricted_at IS NOT NULL FROM persons
          WHERE tenant_id = $1 AND id = $2",
    )
    .bind(tenant_id)
    .bind(id)
    .fetch_one(conn)
    .await
}

/// Every patient row still active for this person (they can appear on more
/// than one file), so a death is reflected wherever they're seen.
pub async fn active_patient_ids_for_person(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    person_id: Uuid,
) -> Result<Vec<Uuid>, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT id FROM patients WHERE tenant_id = $1 AND person_id = $2 AND status = 'active'",
    )
    .bind(tenant_id)
    .bind(person_id)
    .fetch_all(conn)
    .await
}
