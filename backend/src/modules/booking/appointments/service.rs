use chrono::{
    DateTime, Datelike, Duration, NaiveDate, NaiveDateTime, NaiveTime, TimeZone, Timelike, Utc,
};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use super::{
    dto::{
        AppointmentFilter, AppointmentResponse, AppointmentStatus, FreeSlot, FreeSlotsFilter,
        NewAppointment, NewWalkIn, Reschedule,
    },
    repository as repo,
};
use crate::{
    common::{
        audit,
        auth::TenantUser,
        db,
        error::{AppError, AppResult},
        permission::Permission,
        validation,
        ws::{
            bus::EventBus,
            event::{Event, EventKind},
        },
    },
    modules::{
        billing::providers::{self, dto::ProviderKind},
        booking::{appointment_types, locations, reminders},
    },
};

#[derive(Clone)]
pub struct AppointmentsService {
    pool: PgPool,
    bus: EventBus,
}

impl AppointmentsService {
    pub fn new(pool: PgPool, bus: EventBus) -> Self {
        Self { pool, bus }
    }

    pub async fn book(
        &self,
        actor: &TenantUser,
        input: NewAppointment,
    ) -> AppResult<AppointmentResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        authorize_overbook(actor, input.overbook)?;
        patient_exists(&mut tx, t, input.patient_id).await?;
        providers::service::usable(
            &mut tx,
            t,
            input.practitioner_id,
            Some(ProviderKind::Practice),
            "practitioner",
        )
        .await?;
        locations::service::usable(&mut tx, t, input.location_id).await?;
        if let Some(room_id) = input.room_id {
            locations::service::usable_room(&mut tx, t, room_id, Some(input.location_id)).await?;
        }
        let at = appointment_types::repository::find(&mut tx, t, input.appointment_type_id)
            .await?
            .ok_or(AppError::NotFound("appointment type"))?;
        if !at.is_active {
            return Err(AppError::validation("That appointment type is inactive"));
        }
        let ends_at = input
            .ends_at
            .unwrap_or(input.starts_at + Duration::minutes(i64::from(at.default_duration_mins)));
        if ends_at <= input.starts_at {
            return Err(AppError::validation("ends_at must be after starts_at"));
        }

        if !input.overbook {
            check_no_conflict(
                &mut tx,
                t,
                input.practitioner_id,
                input.room_id,
                input.starts_at,
                ends_at,
                None,
            )
            .await?;
        }

        let id = repo::insert(
            &mut tx,
            t,
            input.patient_id,
            input.practitioner_id,
            input.location_id,
            input.room_id,
            input.appointment_type_id,
            input.starts_at,
            ends_at,
            AppointmentStatus::Booked.as_str(),
            input.notes.as_deref(),
            input.overbook,
            actor.user_id,
        )
        .await?;

        let response = self
            .finish_mutation(
                &mut tx,
                t,
                id,
                actor.user_id,
                "appointment.booked",
                input.overbook,
            )
            .await?;
        tx.commit().await?;
        Ok(response)
    }

    pub async fn walk_in(
        &self,
        actor: &TenantUser,
        input: NewWalkIn,
    ) -> AppResult<AppointmentResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        authorize_overbook(actor, input.overbook)?;
        patient_exists(&mut tx, t, input.patient_id).await?;
        providers::service::usable(
            &mut tx,
            t,
            input.practitioner_id,
            Some(ProviderKind::Practice),
            "practitioner",
        )
        .await?;
        locations::service::usable(&mut tx, t, input.location_id).await?;
        if let Some(room_id) = input.room_id {
            locations::service::usable_room(&mut tx, t, room_id, Some(input.location_id)).await?;
        }
        let at = appointment_types::repository::find(&mut tx, t, input.appointment_type_id)
            .await?
            .ok_or(AppError::NotFound("appointment type"))?;
        if !at.is_active {
            return Err(AppError::validation("That appointment type is inactive"));
        }
        let starts_at = Utc::now();
        let ends_at = starts_at + Duration::minutes(i64::from(at.default_duration_mins));

        if !input.overbook {
            check_no_conflict(
                &mut tx,
                t,
                input.practitioner_id,
                input.room_id,
                starts_at,
                ends_at,
                None,
            )
            .await?;
        }

        let id = repo::insert(
            &mut tx,
            t,
            input.patient_id,
            input.practitioner_id,
            input.location_id,
            input.room_id,
            input.appointment_type_id,
            starts_at,
            ends_at,
            AppointmentStatus::Arrived.as_str(),
            input.notes.as_deref(),
            input.overbook,
            actor.user_id,
        )
        .await?;

        let response = self
            .finish_mutation(
                &mut tx,
                t,
                id,
                actor.user_id,
                "appointment.walk_in",
                input.overbook,
            )
            .await?;
        tx.commit().await?;
        Ok(response)
    }

    pub async fn get(&self, actor: &TenantUser, id: Uuid) -> AppResult<AppointmentResponse> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let row = find(&mut tx, actor.tenant_id, id).await?;
        tx.commit().await?;
        Ok(row)
    }

    pub async fn list(
        &self,
        actor: &TenantUser,
        filter: &AppointmentFilter,
    ) -> AppResult<Vec<AppointmentResponse>> {
        let mut tx = db::begin(&self.pool, actor.scope()).await?;
        let rows = repo::list(&mut tx, actor.tenant_id, filter).await?;
        tx.commit().await?;
        Ok(rows)
    }

    pub async fn reschedule(
        &self,
        actor: &TenantUser,
        id: Uuid,
        input: Reschedule,
    ) -> AppResult<AppointmentResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        let core = repo::find_core(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("appointment"))?;
        authorize_mutation(actor, core.created_by)?;
        if AppointmentStatus::from_db(&core.status)
            .map_err(AppError::Internal)?
            .is_final()
        {
            return Err(AppError::Conflict(format!(
                "This appointment is already {}",
                core.status
            )));
        }
        authorize_overbook(actor, input.overbook)?;

        let practitioner_id = input.practitioner_id.unwrap_or(core.practitioner_id);
        if input.practitioner_id.is_some() {
            providers::service::usable(
                &mut tx,
                t,
                practitioner_id,
                Some(ProviderKind::Practice),
                "practitioner",
            )
            .await?;
        }
        let room_id = input.room_id.unwrap_or(core.room_id);
        if let Some(room_id) = room_id
            && Some(room_id) != core.room_id
        {
            locations::service::usable_room(&mut tx, t, room_id, None).await?;
        }

        if !input.overbook {
            check_no_conflict(
                &mut tx,
                t,
                practitioner_id,
                room_id,
                input.starts_at,
                input.ends_at,
                Some(id),
            )
            .await?;
        }

        repo::reschedule(
            &mut tx,
            t,
            id,
            practitioner_id,
            room_id,
            input.starts_at,
            input.ends_at,
            input.overbook,
        )
        .await?;

        let response = self
            .finish_mutation(
                &mut tx,
                t,
                id,
                actor.user_id,
                "appointment.rescheduled",
                input.overbook,
            )
            .await?;
        tx.commit().await?;
        Ok(response)
    }

    pub async fn set_status(
        &self,
        actor: &TenantUser,
        id: Uuid,
        status: AppointmentStatus,
        reason: Option<String>,
    ) -> AppResult<AppointmentResponse> {
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        let core = repo::find_core(&mut tx, t, id)
            .await?
            .ok_or(AppError::NotFound("appointment"))?;
        authorize_mutation(actor, core.created_by)?;
        if AppointmentStatus::from_db(&core.status)
            .map_err(AppError::Internal)?
            .is_final()
        {
            return Err(AppError::Conflict(format!(
                "This appointment is already {}",
                core.status
            )));
        }

        let cancel_reason = if status == AppointmentStatus::Cancelled {
            Some(validation::text(
                "reason",
                reason.as_deref().unwrap_or(""),
                500,
            )?)
        } else {
            None
        };

        repo::set_status(
            &mut tx,
            t,
            id,
            status.as_str(),
            cancel_reason.as_deref(),
            actor.user_id,
            Utc::now(),
        )
        .await?;

        let response = self
            .finish_mutation(
                &mut tx,
                t,
                id,
                actor.user_id,
                "appointment.status_changed",
                false,
            )
            .await?;
        tx.commit().await?;
        Ok(response)
    }

    pub async fn free_slots(
        &self,
        actor: &TenantUser,
        f: FreeSlotsFilter,
    ) -> AppResult<Vec<FreeSlot>> {
        if f.to < f.from {
            return Err(AppError::validation("to must not be before from"));
        }
        if (f.to - f.from).num_days() > 62 {
            return Err(AppError::validation(
                "The free-slots range is limited to 62 days",
            ));
        }
        let t = actor.tenant_id;
        let mut tx = db::begin(&self.pool, actor.scope()).await?;

        let at = appointment_types::repository::find(&mut tx, t, f.appointment_type_id)
            .await?
            .ok_or(AppError::NotFound("appointment type"))?;
        if !at.is_active {
            return Err(AppError::validation("That appointment type is inactive"));
        }
        let duration_mins = i64::from(at.default_duration_mins);

        let tz_name = repo::tenant_time_zone(&mut tx, t).await?;
        let tz: chrono_tz::Tz = tz_name
            .parse()
            .map_err(|_| AppError::Internal(anyhow::anyhow!("invalid tenant time zone")))?;

        let hours = repo::working_hours_for(&mut tx, t, f.practitioner_id, f.location_id).await?;
        let exceptions = repo::exceptions_for(&mut tx, t, f.practitioner_id, f.from, f.to).await?;

        let window_start = tz
            .from_local_datetime(&NaiveDateTime::new(f.from, NaiveTime::MIN))
            .single()
            .map(|d| d.with_timezone(&Utc));
        let window_end = tz
            .from_local_datetime(&NaiveDateTime::new(f.to, NaiveTime::MIN))
            .single()
            .map(|d| d.with_timezone(&Utc) + Duration::days(1));
        let booked = match (window_start, window_end) {
            (Some(s), Some(e)) => repo::booked_ranges(&mut tx, t, f.practitioner_id, s, e).await?,
            _ => Vec::new(),
        };
        tx.commit().await?;

        Ok(compute_free_slots(
            &hours,
            &exceptions,
            f.from,
            f.to,
            f.practitioner_id,
            f.location_id,
            duration_mins,
            &tz,
            &booked,
        ))
    }

    async fn finish_mutation(
        &self,
        tx: &mut sqlx::Transaction<'static, sqlx::Postgres>,
        tenant_id: Uuid,
        id: Uuid,
        by: Uuid,
        action: &'static str,
        overbooked: bool,
    ) -> AppResult<AppointmentResponse> {
        let response = find(tx, tenant_id, id).await?;

        match action {
            "appointment.booked" | "appointment.walk_in" | "appointment.rescheduled" => {
                reminders::service::schedule_reminders(tx, tenant_id, id, response.starts_at)
                    .await?;
            }
            "appointment.status_changed"
                if matches!(response.status.as_str(), "cancelled" | "no_show") =>
            {
                reminders::service::skip_reminders(
                    tx,
                    tenant_id,
                    id,
                    &format!("appointment {}", response.status),
                )
                .await?;
            }
            _ => {}
        }

        self.bus
            .publish(
                tx,
                &Event::new(tenant_id, EventKind::AppointmentChanged, id).status(&response.status),
            )
            .await?;
        audit::record(
            tx,
            tenant_id,
            by,
            action,
            "appointment",
            id,
            serde_json::json!({ "status": response.status, "overbooked": overbooked }),
        )
        .await?;
        Ok(response)
    }
}

/// Starting a consultation from this appointment: moves it to
/// `in_consultation` if it's in a state that can still start one.
pub async fn mark_in_consultation(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    appointment_id: Uuid,
    by: Uuid,
) -> AppResult<()> {
    let core = repo::find_core(conn, tenant_id, appointment_id)
        .await?
        .ok_or(AppError::NotFound("appointment"))?;
    let status = AppointmentStatus::from_db(&core.status).map_err(AppError::Internal)?;
    if status.is_final() {
        return Err(AppError::Conflict(format!(
            "This appointment is already {}",
            core.status
        )));
    }
    repo::set_status(
        conn,
        tenant_id,
        appointment_id,
        AppointmentStatus::InConsultation.as_str(),
        None,
        by,
        Utc::now(),
    )
    .await?;
    Ok(())
}

/// Completing the encounter: the linked appointment is done too.
pub async fn mark_completed(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    appointment_id: Uuid,
    by: Uuid,
) -> AppResult<()> {
    repo::set_status(
        conn,
        tenant_id,
        appointment_id,
        AppointmentStatus::Completed.as_str(),
        None,
        by,
        Utc::now(),
    )
    .await?;
    Ok(())
}

async fn find(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    id: Uuid,
) -> AppResult<AppointmentResponse> {
    repo::find(conn, tenant_id, id)
        .await?
        .ok_or(AppError::NotFound("appointment"))
}

async fn patient_exists(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    patient_id: Uuid,
) -> AppResult<()> {
    if crate::modules::people::patients::repository::find(conn, tenant_id, patient_id)
        .await?
        .is_none()
    {
        return Err(AppError::NotFound("patient"));
    }
    Ok(())
}

/// A booking (or move) you didn't create needs `appointments.manage`.
fn authorize_mutation(actor: &TenantUser, created_by: Option<Uuid>) -> AppResult<()> {
    if created_by == Some(actor.user_id) {
        return Ok(());
    }
    if actor.has(Permission::AppointmentsManage) {
        return Ok(());
    }
    Err(AppError::forbidden())
}

fn authorize_overbook(actor: &TenantUser, overbook: bool) -> AppResult<()> {
    if overbook && !actor.has(Permission::AppointmentsOverbook) {
        return Err(AppError::forbidden());
    }
    Ok(())
}

async fn check_no_conflict(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    practitioner_id: Uuid,
    room_id: Option<Uuid>,
    starts_at: DateTime<Utc>,
    ends_at: DateTime<Utc>,
    exclude_id: Option<Uuid>,
) -> AppResult<()> {
    if repo::practitioner_conflict(
        conn,
        tenant_id,
        practitioner_id,
        starts_at,
        ends_at,
        exclude_id,
    )
    .await?
    {
        return Err(AppError::Conflict(
            "That practitioner already has an appointment then".into(),
        ));
    }
    if let Some(room_id) = room_id
        && repo::room_conflict(conn, tenant_id, room_id, starts_at, ends_at, exclude_id).await?
    {
        return Err(AppError::Conflict(
            "That room is already booked then".into(),
        ));
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn compute_free_slots(
    hours: &[repo::WorkingHourRow],
    exceptions: &[repo::ExceptionRow],
    from: NaiveDate,
    to: NaiveDate,
    practitioner_id: Uuid,
    location_filter: Option<Uuid>,
    duration_mins: i64,
    tz: &chrono_tz::Tz,
    booked: &[(DateTime<Utc>, DateTime<Utc>)],
) -> Vec<FreeSlot> {
    let now = Utc::now();
    let mut slots = Vec::new();
    let mut date = from;
    while date <= to {
        let weekday = date.weekday().num_days_from_monday() as i16;
        for shift in hours.iter().filter(|h| h.weekday == weekday) {
            if let Some(loc) = location_filter
                && shift.location_id != loc
            {
                continue;
            }
            let Some((day_start, day_end)) = day_window(shift, exceptions, date, practitioner_id)
            else {
                continue;
            };

            let mut cur = mins_since_midnight(day_start);
            let day_end_m = mins_since_midnight(day_end);
            while cur + duration_mins <= day_end_m {
                let seg_end = cur + duration_mins;
                let start_naive = NaiveDateTime::new(date, time_from_mins(cur));
                let end_naive = NaiveDateTime::new(date, time_from_mins(seg_end));
                if let (Some(s), Some(e)) = (
                    tz.from_local_datetime(&start_naive)
                        .single()
                        .map(|d| d.with_timezone(&Utc)),
                    tz.from_local_datetime(&end_naive)
                        .single()
                        .map(|d| d.with_timezone(&Utc)),
                ) && s >= now
                    && !booked.iter().any(|(bs, be)| *bs < e && *be > s)
                {
                    slots.push(FreeSlot {
                        location_id: shift.location_id,
                        starts_at: s,
                        ends_at: e,
                    });
                }
                cur = seg_end;
            }
        }
        date = date.succ_opt().unwrap_or(date);
        if date == from {
            break;
        }
    }
    slots
}

/// The hours a shift runs on this date, after exceptions: `None` when the
/// day is off (leave or a public holiday). A provider-specific exception
/// wins over a location-wide one when both give hours.
fn day_window(
    shift: &repo::WorkingHourRow,
    exceptions: &[repo::ExceptionRow],
    date: NaiveDate,
    practitioner_id: Uuid,
) -> Option<(NaiveTime, NaiveTime)> {
    let matching: Vec<&repo::ExceptionRow> = exceptions
        .iter()
        .filter(|e| e.location_id == shift.location_id && e.date == date)
        .collect();
    if matching
        .iter()
        .any(|e| matches!(e.kind.as_str(), "leave" | "public_holiday"))
    {
        return None;
    }
    if let Some(e) = matching
        .iter()
        .find(|e| e.provider_id == Some(practitioner_id))
        .or_else(|| matching.first())
    {
        return Some((e.starts_at?, e.ends_at?));
    }
    Some((shift.starts_at, shift.ends_at))
}

fn mins_since_midnight(t: NaiveTime) -> i64 {
    i64::from(t.hour()) * 60 + i64::from(t.minute())
}

fn time_from_mins(m: i64) -> NaiveTime {
    NaiveTime::from_hms_opt((m / 60) as u32, (m % 60) as u32, 0).unwrap_or(NaiveTime::MIN)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wh(
        location_id: Uuid,
        weekday: i16,
        start: (u32, u32),
        end: (u32, u32),
    ) -> repo::WorkingHourRow {
        repo::WorkingHourRow {
            location_id,
            weekday,
            starts_at: NaiveTime::from_hms_opt(start.0, start.1, 0).unwrap(),
            ends_at: NaiveTime::from_hms_opt(end.0, end.1, 0).unwrap(),
        }
    }

    #[test]
    fn day_window_defaults_to_the_weekly_shift() {
        let loc = Uuid::from_u128(1);
        let shift = wh(loc, 0, (8, 0), (12, 0));
        let date = NaiveDate::from_ymd_opt(2026, 1, 5).unwrap(); // a Monday
        let got = day_window(&shift, &[], date, Uuid::from_u128(9));
        assert_eq!(
            got,
            Some((
                NaiveTime::from_hms_opt(8, 0, 0).unwrap(),
                NaiveTime::from_hms_opt(12, 0, 0).unwrap()
            ))
        );
    }

    #[test]
    fn leave_closes_the_day_even_with_a_location_wide_half_day() {
        let loc = Uuid::from_u128(1);
        let prac = Uuid::from_u128(9);
        let shift = wh(loc, 0, (8, 0), (12, 0));
        let date = NaiveDate::from_ymd_opt(2026, 1, 5).unwrap();
        let exceptions = vec![
            repo::ExceptionRow {
                location_id: loc,
                provider_id: Some(prac),
                date,
                kind: "leave".into(),
                starts_at: None,
                ends_at: None,
            },
            repo::ExceptionRow {
                location_id: loc,
                provider_id: None,
                date,
                kind: "half_day".into(),
                starts_at: Some(NaiveTime::from_hms_opt(8, 0, 0).unwrap()),
                ends_at: Some(NaiveTime::from_hms_opt(10, 0, 0).unwrap()),
            },
        ];
        assert_eq!(day_window(&shift, &exceptions, date, prac), None);
    }

    #[test]
    fn provider_specific_exception_overrides_a_location_wide_one() {
        let loc = Uuid::from_u128(1);
        let prac = Uuid::from_u128(9);
        let shift = wh(loc, 0, (8, 0), (17, 0));
        let date = NaiveDate::from_ymd_opt(2026, 1, 5).unwrap();
        let exceptions = vec![
            repo::ExceptionRow {
                location_id: loc,
                provider_id: None,
                date,
                kind: "extra_hours".into(),
                starts_at: Some(NaiveTime::from_hms_opt(7, 0, 0).unwrap()),
                ends_at: Some(NaiveTime::from_hms_opt(18, 0, 0).unwrap()),
            },
            repo::ExceptionRow {
                location_id: loc,
                provider_id: Some(prac),
                date,
                kind: "half_day".into(),
                starts_at: Some(NaiveTime::from_hms_opt(8, 0, 0).unwrap()),
                ends_at: Some(NaiveTime::from_hms_opt(12, 0, 0).unwrap()),
            },
        ];
        let got = day_window(&shift, &exceptions, date, prac).unwrap();
        assert_eq!(
            got,
            (
                NaiveTime::from_hms_opt(8, 0, 0).unwrap(),
                NaiveTime::from_hms_opt(12, 0, 0).unwrap()
            )
        );
    }

    #[test]
    fn compute_free_slots_slices_the_shift_and_skips_booked_time() {
        let loc = Uuid::from_u128(1);
        let prac = Uuid::from_u128(9);
        let hours = vec![wh(loc, 0, (8, 0), (9, 0))]; // Monday 08:00-09:00, 30 min slots
        let date = NaiveDate::from_ymd_opt(2030, 1, 7).unwrap(); // a Monday, well in the future
        let tz: chrono_tz::Tz = "Africa/Johannesburg".parse().unwrap();
        let booked_start = tz
            .from_local_datetime(&NaiveDateTime::new(
                date,
                NaiveTime::from_hms_opt(8, 30, 0).unwrap(),
            ))
            .unwrap()
            .with_timezone(&Utc);
        let booked_end = booked_start + Duration::minutes(30);
        let slots = compute_free_slots(
            &hours,
            &[],
            date,
            date,
            prac,
            None,
            30,
            &tz,
            &[(booked_start, booked_end)],
        );
        assert_eq!(slots.len(), 1, "the 08:30 slot is already booked");
        assert_eq!(slots[0].location_id, loc);
    }

    #[test]
    fn compute_free_slots_respects_a_location_filter() {
        let loc_a = Uuid::from_u128(1);
        let loc_b = Uuid::from_u128(2);
        let prac = Uuid::from_u128(9);
        let hours = vec![wh(loc_a, 0, (8, 0), (9, 0)), wh(loc_b, 0, (8, 0), (9, 0))];
        let date = NaiveDate::from_ymd_opt(2030, 1, 7).unwrap();
        let tz: chrono_tz::Tz = "Africa/Johannesburg".parse().unwrap();
        let slots = compute_free_slots(&hours, &[], date, date, prac, Some(loc_b), 30, &tz, &[]);
        assert!(slots.iter().all(|s| s.location_id == loc_b));
        assert_eq!(slots.len(), 2);
    }
}
