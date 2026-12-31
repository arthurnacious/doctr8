use std::sync::Arc;

use axum::extract::FromRef;
use sqlx::PgPool;

use crate::{
    common::{jwt::JwtKeys, storage::ObjectStore, ws::EventBus},
    config::Config,
    modules::{
        access::{
            auth::service::AuthService, roles::service::RolesService,
            tenants::service::TenantsService, users::service::UsersService,
        },
        billing::{
            cashup::service::CashupService, claims::service::ClaimsService,
            debtors::service::DebtorsService, drafts::service::DraftsService,
            era::service::EraService, invoices::service::InvoicesService,
            ledger::service::LedgerService, providers::service::ProvidersService,
            statements::service::StatementsService, transactions::service::TransactionsService,
        },
        booking::{
            appointment_types::service::AppointmentTypesService,
            appointments::service::AppointmentsService, locations::service::LocationsService,
            reminders::service::ReminderSettingsService, schedules::service::SchedulesService,
            waiting_list::service::WaitingListService,
        },
        clinical::{
            allergies::service::AllergiesService,
            chronic_conditions::service::ChronicConditionsService,
            diagnoses::service::DiagnosesService, encounters::service::EncountersService,
            letters::service::LettersService, notes::service::NotesService,
            prescriptions::service::PrescriptionsService, vitals::service::VitalsService,
        },
        coding::service::CodingService,
        compliance::{
            access_log::service::AccessLogService, data_requests::service::DataRequestsService,
            retention::service::RetentionService,
        },
        people::{
            accounts::service::AccountsService, consent::service::ConsentService,
            documents::service::DocumentsService, memberships::service::MembershipsService,
            patients::service::PatientsService, persons::service::PersonsService,
        },
        reporting::service::ReportingService,
    },
};

/// Application container. Handlers pull exactly what they need via
/// `State<RolesService>` etc. (`FromRef`), much like NestJS constructor injection.
#[derive(Clone, FromRef)]
pub struct AppState {
    pub config: Arc<Config>,
    /// Shared with every service below; also used directly by `/ready`'s
    /// database and migration checks.
    pub pool: PgPool,
    pub jwt: JwtKeys,
    pub auth: AuthService,
    pub tenants: TenantsService,
    pub users: UsersService,
    pub roles: RolesService,
    pub persons: PersonsService,
    pub memberships: MembershipsService,
    pub accounts: AccountsService,
    pub patients: PatientsService,
    pub events: EventBus,
    pub coding: CodingService,
    pub providers: ProvidersService,
    pub invoices: InvoicesService,
    pub claims: ClaimsService,
    pub drafts: DraftsService,
    pub transactions: TransactionsService,
    pub era: EraService,
    pub statements: StatementsService,
    pub debtors: DebtorsService,
    pub cashup: CashupService,
    pub ledger: LedgerService,
    pub documents: DocumentsService,
    pub consent: ConsentService,
    pub appointment_types: AppointmentTypesService,
    pub locations: LocationsService,
    pub schedules: SchedulesService,
    pub appointments: AppointmentsService,
    pub reminder_settings: ReminderSettingsService,
    pub waiting_list: WaitingListService,
    pub reporting: ReportingService,
    pub encounters: EncountersService,
    pub notes: NotesService,
    pub vitals: VitalsService,
    pub allergies: AllergiesService,
    pub chronic_conditions: ChronicConditionsService,
    pub diagnoses: DiagnosesService,
    pub prescriptions: PrescriptionsService,
    pub letters: LettersService,
    pub access_log: AccessLogService,
    pub data_requests: DataRequestsService,
    pub retention: RetentionService,
}

impl AppState {
    pub fn new(pool: PgPool, config: Config) -> Self {
        Self::with_events(pool, config, EventBus::new())
    }

    pub fn with_events(pool: PgPool, config: Config, events: EventBus) -> Self {
        let config = Arc::new(config);
        let jwt = JwtKeys::with_previous(
            config.jwt_secret.as_bytes(),
            config.jwt_secret_previous.as_deref().map(str::as_bytes),
            &config.jwt_issuer,
            config.access_token_ttl_secs,
        );
        let transactions = TransactionsService::new(pool.clone(), events.clone());
        Self {
            auth: AuthService::new(pool.clone(), jwt.clone(), config.clone()),
            tenants: TenantsService::new(pool.clone()),
            users: UsersService::new(pool.clone()),
            roles: RolesService::new(pool.clone()),
            persons: PersonsService::new(
                pool.clone(),
                events.clone(),
                config.field_encryption_key.clone(),
            ),
            memberships: MembershipsService::new(pool.clone(), events.clone()),
            accounts: AccountsService::new(
                pool.clone(),
                events.clone(),
                config.field_encryption_key.clone(),
            ),
            patients: PatientsService::new(
                pool.clone(),
                events.clone(),
                config.field_encryption_key.clone(),
            ),
            coding: CodingService::new(pool.clone()),
            providers: ProvidersService::new(pool.clone()),
            invoices: InvoicesService::new(pool.clone(), events.clone()),
            claims: ClaimsService::new(pool.clone(), events.clone()),
            drafts: DraftsService::new(pool.clone(), events.clone()),
            transactions: transactions.clone(),
            era: EraService::new(pool.clone(), events.clone()),
            statements: StatementsService::new(pool.clone()),
            debtors: DebtorsService::new(pool.clone(), transactions),
            cashup: CashupService::new(pool.clone(), events.clone()),
            ledger: LedgerService::new(pool.clone()),
            consent: ConsentService::new(pool.clone(), events.clone()),
            appointment_types: AppointmentTypesService::new(pool.clone()),
            locations: LocationsService::new(pool.clone()),
            schedules: SchedulesService::new(pool.clone()),
            appointments: AppointmentsService::new(pool.clone(), events.clone()),
            reminder_settings: ReminderSettingsService::new(pool.clone()),
            waiting_list: WaitingListService::new(pool.clone()),
            reporting: ReportingService::new(pool.clone()),
            encounters: EncountersService::new(pool.clone(), events.clone()),
            notes: NotesService::new(pool.clone()),
            vitals: VitalsService::new(pool.clone()),
            allergies: AllergiesService::new(pool.clone()),
            chronic_conditions: ChronicConditionsService::new(pool.clone()),
            diagnoses: DiagnosesService::new(pool.clone()),
            prescriptions: PrescriptionsService::new(pool.clone()),
            letters: LettersService::new(pool.clone()),
            documents: DocumentsService::new(
                pool.clone(),
                events.clone(),
                ObjectStore::new(&config.s3),
            ),
            access_log: AccessLogService::new(pool.clone()),
            data_requests: DataRequestsService::new(
                pool.clone(),
                PersonsService::new(
                    pool.clone(),
                    events.clone(),
                    config.field_encryption_key.clone(),
                ),
                ConsentService::new(pool.clone(), events.clone()),
                EncountersService::new(pool.clone(), events.clone()),
                VitalsService::new(pool.clone()),
                AllergiesService::new(pool.clone()),
                ChronicConditionsService::new(pool.clone()),
                LettersService::new(pool.clone()),
                DocumentsService::new(pool.clone(), events.clone(), ObjectStore::new(&config.s3)),
            ),
            retention: RetentionService::new(pool.clone()),
            events,
            jwt,
            config,
            pool,
        }
    }
}
