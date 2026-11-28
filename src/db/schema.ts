import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

// 1. Users & RBAC Identity
export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    uid: text('uid').notNull().unique(),
    karncareId: text('karncare_id').notNull().unique(),
    fullName: text('full_name').notNull().default('Karncare User'),
    email: text('email').notNull(),
    mobile: text('mobile').default(''),
    mobileVerified: boolean('mobile_verified').notNull().default(false),
    role: text('role').notNull().default('customer'),
    preferredLanguage: text('preferred_language').notNull().default('en'),
    verificationStatus: text('verification_status').notNull().default('verified'),
    isActive: boolean('is_active').notNull().default(true),
    referralCode: text('referral_code').notNull().unique(),
    referredByCode: text('referred_by_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_users_role').on(table.role),
    index('idx_users_email').on(table.email),
  ]
);

// 2. Customer Profiles, Patient Profiles & Authorised Family Access
export const patientProfiles = pgTable(
  'patient_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerUserId: uuid('customer_user_id')
      .references(() => users.id)
      .notNull(),
    patientName: text('patient_name').notNull(),
    age: integer('age').notNull(),
    gender: text('gender').notNull(),
    mobilityStatus: text('mobility_status').notNull().default('assisted'),
    medicalNotes: text('medical_notes').notNull().default(''),
    locality: text('locality').notNull().default('Indiranagar'),
    city: text('city').notNull().default('Bengaluru'),
    address: text('address').notNull(),
    lat: doublePrecision('lat').notNull().default(12.9784),
    lng: doublePrecision('lng').notNull().default(77.6408),
    emergencyContactName: text('emergency_contact_name').notNull(),
    emergencyContactPhone: text('emergency_contact_phone').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_patient_customer').on(table.customerUserId)]
);

export const familyAccess = pgTable('family_access', {
  id: uuid('id').defaultRandom().primaryKey(),
  patientId: uuid('patient_id')
    .references(() => patientProfiles.id)
    .notNull(),
  ownerUserId: uuid('owner_user_id')
    .references(() => users.id)
    .notNull(),
  familyMemberName: text('family_member_name').notNull(),
  familyMemberMobile: text('family_member_mobile').notNull(),
  relationship: text('relationship').notNull(),
  canApproveReplacement: boolean('can_approve_replacement').notNull().default(true),
  canConfirmHandover: boolean('can_confirm_handover').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 3. Marketplace Providers (Agencies, Doctors, Hospitals, Clinics, Pharmacies, Equipment Vendors, Ambulances)
export const providers = pgTable(
  'providers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerUserId: uuid('owner_user_id').references(() => users.id),
    providerCode: text('provider_code').notNull().unique(),
    providerType: text('provider_type').notNull(), // agency | doctor | hospital | clinic | pharmacy | equipment_vendor | ambulance
    name: text('name').notNull(),
    registrationNumber: text('registration_number').notNull(),
    licenceType: text('licence_type').notNull(),
    locality: text('locality').notNull(),
    city: text('city').notNull().default('Bengaluru'),
    lat: doublePrecision('lat').notNull().default(12.9716),
    lng: doublePrecision('lng').notNull().default(77.5946),
    languages: jsonb('languages').$type<string[]>().notNull().default(['English', 'Kannada']),
    specialties: jsonb('specialties').$type<string[]>().notNull().default([]),
    basePricePaise: integer('base_price_paise').notNull().default(80000),
    travelFeePaise: integer('travel_fee_paise').notNull().default(15000),
    commissionRateBps: integer('commission_rate_bps').notNull().default(1200), // 12%
    ratingAvg: integer('rating_avg').notNull().default(480), // 4.80 * 100
    ratingCount: integer('rating_count').notNull().default(24),
    isVerified: boolean('is_verified').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    avatarUrl: text('avatar_url').default(''),
    catalogItems: jsonb('catalog_items').$type<Array<{ sku: string; name: string; pricePaise: number; stock: number; requiresRx: boolean }>>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_providers_type').on(table.providerType),
    index('idx_providers_locality').on(table.locality),
  ]
);

// 4. Staff Profiles (Caretakers, Trained Caregivers, ANM, GNM, BSc Nursing, Registered Nurses)
export const staffProfiles = pgTable(
  'staff_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id').references(() => users.id),
    agencyId: uuid('agency_id').references(() => providers.id),
    staffCode: text('staff_code').notNull().unique(),
    fullName: text('full_name').notNull(),
    category: text('category').notNull(), // caretaker | trained_caregiver | anm | gnm | bsc_nursing | registered_nurse
    qualification: text('qualification').notNull(),
    nursingCouncilRegNo: text('nursing_council_reg_no').default(''),
    experienceYears: integer('experience_years').notNull().default(2),
    skills: jsonb('skills').$type<string[]>().notNull().default([]),
    languages: jsonb('languages').$type<string[]>().notNull().default(['English', 'Kannada']),
    serviceArea: text('service_area').notNull().default('Indiranagar'),
    city: text('city').notNull().default('Bengaluru'),
    lat: doublePrecision('lat').notNull().default(12.9784),
    lng: doublePrecision('lng').notNull().default(77.6408),
    shift8hPaise: integer('shift_8h_paise').notNull().default(85000),
    shift10hPaise: integer('shift_10h_paise').notNull().default(105000),
    shift12hPaise: integer('shift_12h_paise').notNull().default(125000),
    shift24hPaise: integer('shift_24h_paise').notNull().default(210000),
    oneTimeVisitPaise: integer('one_time_visit_paise').notNull().default(65000),
    ratingAvg: integer('rating_avg').notNull().default(485),
    ratingCount: integer('rating_count').notNull().default(32),
    availabilityStatus: text('availability_status').notNull().default('available'), // available | on_duty | replacement_pending | suspended
    verificationStatus: text('verification_status').notNull().default('verified'),
    bankVerified: boolean('bank_verified').notNull().default(true),
    avatarUrl: text('avatar_url').default(''),
    emergencyContactPhone: text('emergency_contact_phone').notNull().default('+91-98450-11223'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_staff_category').on(table.category),
    index('idx_staff_availability').on(table.availabilityStatus),
    index('idx_staff_area').on(table.serviceArea),
  ]
);

// 4b. Staff Verification Documents (Private Firebase Cloud Storage Objects)
export const staffDocuments = pgTable(
  'staff_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    staffId: uuid('staff_id')
      .references(() => staffProfiles.id)
      .notNull(),
    uploadedByUserId: uuid('uploaded_by_user_id')
      .references(() => users.id)
      .notNull(),
    documentType: text('document_type').notNull(), // identity_kyc | nursing_registration | qualification_certificate | police_clearance | bank_proof
    originalFileName: text('original_file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    storageBucket: text('storage_bucket').notNull(),
    storagePath: text('storage_path').notNull().unique(),
    sha256Checksum: text('sha256_checksum').notNull(),
    verificationStatus: text('verification_status').notNull().default('pending_admin_review'), // pending_admin_review | approved | rejected
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewNotes: text('review_notes').default(''),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_staff_docs_staff').on(table.staffId),
    index('idx_staff_docs_status').on(table.verificationStatus),
  ]
);

// 4c. Staff Shift Slot & Day-Off Requests (Calendar Scheduling & Admin Approval)
export const staffShiftRequests = pgTable(
  'staff_shift_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    requestCode: text('request_code').notNull().unique(),
    staffId: uuid('staff_id')
      .references(() => staffProfiles.id)
      .notNull(),
    requestedByUserId: uuid('requested_by_user_id')
      .references(() => users.id)
      .notNull(),
    requestType: text('request_type').notNull(), // shift_slot | day_off
    requestDate: text('request_date').notNull(), // YYYY-MM-DD
    shiftSlot: text('shift_slot').notNull(), // morning_8h | day_12h | night_12h | full_day_24h | full_day_off
    startTime: text('start_time').notNull().default('08:00'),
    endTime: text('end_time').notNull().default('20:00'),
    reason: text('reason').notNull().default(''),
    status: text('status').notNull().default('pending_approval'), // pending_approval | approved | rejected | cancelled
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    reviewNotes: text('review_notes').default(''),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_shift_req_staff').on(table.staffId),
    index('idx_shift_req_date').on(table.requestDate),
    index('idx_shift_req_status').on(table.status),
  ]
);

// 5. Services & Packages
export const services = pgTable('services', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(),
  title: text('title').notNull(),
  category: text('category').notNull(), // shift_care | one_time_visit | package | hospital_home | medical_transport | equipment
  description: text('description').notNull(),
  allowedStaffCategories: jsonb('allowed_staff_categories').$type<string[]>().notNull().default([]),
  durationHours: integer('duration_hours'),
  basePricePaise: integer('base_price_paise').notNull(),
  travelFeePaise: integer('travel_fee_paise').notNull().default(10000),
  platformFeePaise: integer('platform_fee_paise').notNull().default(5000),
  gstBps: integer('gst_bps').notNull().default(0), // Healthcare exemptions configurable
  isPackage: boolean('is_package').notNull().default(false),
  packageComponents: jsonb('package_components').$type<Array<{ stage: string; providerType: string; scope: string; pricePaise: number }>>().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
});

// 6. Mandatory Agreements & OTP/E-Sign Acceptances
export const agreements = pgTable('agreements', {
  id: uuid('id').defaultRandom().primaryKey(),
  role: text('role').notNull(),
  version: text('version').notNull(),
  titleEn: text('title_en').notNull(),
  titleKn: text('title_kn').notNull(),
  titleHi: text('title_hi').notNull(),
  bodyEn: text('body_en').notNull(),
  bodyKn: text('body_kn').notNull(),
  bodyHi: text('body_hi').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
});

export const agreementAcceptances = pgTable(
  'agreement_acceptances',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id)
      .notNull(),
    agreementId: uuid('agreement_id')
      .references(() => agreements.id)
      .notNull(),
    role: text('role').notNull(),
    version: text('version').notNull(),
    language: text('language').notNull().default('en'),
    otpConfirmed: boolean('otp_confirmed').notNull().default(true),
    acceptedAt: timestamp('accepted_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_agreement_user').on(table.userId)]
);

// 7. Bookings
export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingCode: text('booking_code').notNull().unique(),
    customerUserId: uuid('customer_user_id')
      .references(() => users.id)
      .notNull(),
    patientId: uuid('patient_id').references(() => patientProfiles.id),
    serviceId: uuid('service_id').references(() => services.id),
    providerId: uuid('provider_id').references(() => providers.id),
    assignedStaffId: uuid('assigned_staff_id').references(() => staffProfiles.id),
    bookingType: text('booking_type').notNull(), // shift_care | one_time_visit | package | pharmacy_order | equipment_rental | ambulance
    shiftDurationHours: integer('shift_duration_hours'), // 8 | 10 | 12 | 24 | null
    is24HourDuty: boolean('is_24_hour_duty').notNull().default(false),
    scheduledStart: timestamp('scheduled_start', { withTimezone: true }).notNull(),
    locality: text('locality').notNull().default('Indiranagar'),
    address: text('address').notNull(),
    lat: doublePrecision('lat').notNull().default(12.9784),
    lng: doublePrecision('lng').notNull().default(77.6408),
    careInstructions: text('care_instructions').notNull().default(''),
    status: text('status').notNull().default('confirmed'), // pending_provider | confirmed | active_duty | replacement_pending | completed | cancelled | disputed
    serviceFeePaise: integer('service_fee_paise').notNull(),
    travelFeePaise: integer('travel_fee_paise').notNull().default(0),
    platformFeePaise: integer('platform_fee_paise').notNull().default(0),
    discountPaise: integer('discount_paise').notNull().default(0),
    gstPaise: integer('gst_paise').notNull().default(0),
    totalPaise: integer('total_paise').notNull(),
    paymentStatus: text('payment_status').notNull().default('paid'),
    customerOtp: text('customer_otp').notNull().default('482910'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_bookings_customer').on(table.customerUserId),
    index('idx_bookings_staff').on(table.assignedStaffId),
    index('idx_bookings_status').on(table.status),
  ]
);

// 8. Duty Sessions, Attendance & Location Tracking
export const dutySessions = pgTable(
  'duty_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .references(() => bookings.id)
      .notNull(),
    staffId: uuid('staff_id')
      .references(() => staffProfiles.id)
      .notNull(),
    is24HourDuty: boolean('is_24_hour_duty').notNull().default(false),
    status: text('status').notNull().default('active'), // active | replacement_pending | closed_by_ops | completed | emergency_exited
    startOtpVerified: boolean('start_otp_verified').notNull().default(false),
    startLat: doublePrecision('start_lat'),
    startLng: doublePrecision('start_lng'),
    geofenceVerified: boolean('geofence_verified').notNull().default(false),
    trackingActive: boolean('tracking_active').notNull().default(true),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    closedByOpsUserId: uuid('closed_by_ops_user_id').references(() => users.id),
    handoverChecklist: jsonb('handover_checklist').$type<{ vitalsLogged: boolean; medicationsHanded: boolean; equipmentChecked: boolean; patientSafe: boolean }>().default({
      vitalsLogged: false,
      medicationsHanded: false,
      equipmentChecked: false,
      patientSafe: false,
    }),
    handoverConfirmedByCustomer: boolean('handover_confirmed_by_customer').notNull().default(false),
  },
  (table) => [index('idx_duty_booking').on(table.bookingId)]
);

export const locationEvents = pgTable('location_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  dutySessionId: uuid('duty_session_id')
    .references(() => dutySessions.id)
    .notNull(),
  staffId: uuid('staff_id')
    .references(() => staffProfiles.id)
    .notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  distanceFromSiteMeters: integer('distance_from_site_meters').notNull().default(0),
  suspiciousFlag: boolean('suspicious_flag').notNull().default(false),
  recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
});

// 9. 24-Hour Replacement Requests
export const replacementRequests = pgTable('replacement_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  ticketCode: text('ticket_code').notNull().unique(),
  bookingId: uuid('booking_id')
    .references(() => bookings.id)
    .notNull(),
  dutySessionId: uuid('duty_session_id')
    .references(() => dutySessions.id)
    .notNull(),
  requestedByUserId: uuid('requested_by_user_id')
    .references(() => users.id)
    .notNull(),
  requestedByRole: text('requested_by_role').notNull(),
  reason: text('reason').notNull(),
  proposedStaffId: uuid('proposed_staff_id').references(() => staffProfiles.id),
  customerApproved: boolean('customer_approved').notNull().default(false),
  replacementStaffAccepted: boolean('replacement_staff_accepted').notNull().default(false),
  handoverCompleted: boolean('handover_completed').notNull().default(false),
  opsClosedByUserId: uuid('ops_closed_by_user_id').references(() => users.id),
  status: text('status').notNull().default('open'), // open | staff_proposed | customer_approved | handover_pending | closed
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }),
});

// 10. Staff Emergency SOS Alerts
export const emergencyAlerts = pgTable('emergency_alerts', {
  id: uuid('id').defaultRandom().primaryKey(),
  alertCode: text('alert_code').notNull().unique(),
  staffId: uuid('staff_id')
    .references(() => staffProfiles.id)
    .notNull(),
  bookingId: uuid('booking_id').references(() => bookings.id),
  emergencyType: text('emergency_type').notNull(), // ambulance_medical | police_safety | general_sos
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  notes: text('notes').default(''),
  status: text('status').notNull().default('active'), // active | acknowledged | resolved
  controlRoomNotes: text('control_room_notes').default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
});

export const incidentReports = pgTable(
  'incident_reports',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reportCode: text('report_code').notNull().unique(),
    staffId: uuid('staff_id')
      .references(() => staffProfiles.id)
      .notNull(),
    reportedByUserId: uuid('reported_by_user_id')
      .references(() => users.id)
      .notNull(),
    bookingId: uuid('booking_id').references(() => bookings.id),
    dutySessionId: uuid('duty_session_id').references(() => dutySessions.id),
    emergencyAlertId: uuid('emergency_alert_id').references(() => emergencyAlerts.id),
    incidentType: text('incident_type').notNull(), // ambulance_medical | police_safety | general_sos | patient_fall_clinical | harassment_unsafe_site | medication_equipment_failure
    severity: text('severity').notNull().default('critical'), // critical | high | moderate
    incidentTime: timestamp('incident_time', { withTimezone: true }).notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    gpsAccuracyMeters: integer('gps_accuracy_meters'),
    locationSummary: text('location_summary').default(''),
    description: text('description').notNull(),
    immediateActionTaken: text('immediate_action_taken').default(''),
    status: text('status').notNull().default('submitted'), // submitted | under_review | escalated | resolved
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_incident_reports_staff').on(table.staffId),
    index('idx_incident_reports_type').on(table.incidentType),
    index('idx_incident_reports_status').on(table.status),
    index('idx_incident_reports_time').on(table.incidentTime),
  ]
);

export const emergencyDispatches = pgTable(
  'emergency_dispatches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    dispatchCode: text('dispatch_code').notNull().unique(),
    triggeredByUserId: uuid('triggered_by_user_id').references(() => users.id),
    triggeredByKarncareId: text('triggered_by_karncare_id').notNull().default('GUEST-SOS'),
    dispatchMode: text('dispatch_mode').notNull().default('ambulance_dispatch'), // ambulance_dispatch | nearby_responders
    emergencyCategory: text('emergency_category').notNull().default('medical_ambulance'),
    serviceArea: text('service_area').notNull().default('Indiranagar, Bengaluru'),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    gpsAccuracyMeters: integer('gps_accuracy_meters'),
    locationSource: text('location_source').notNull().default('browser_gps'),
    callerPhone: text('caller_phone').default(''),
    notes: text('notes').default(''),
    assignedProviderId: uuid('assigned_provider_id').references(() => providers.id),
    assignedProviderCode: text('assigned_provider_code').default(''),
    assignedProviderName: text('assigned_provider_name').default(''),
    nearestDistanceKm: doublePrecision('nearest_distance_km'),
    estimatedEtaMinutes: integer('estimated_eta_minutes'),
    notifiedResponders: jsonb('notified_responders')
      .$type<
        Array<{
          code: string;
          name: string;
          responderType: string;
          locality: string;
          distanceKm: number;
          etaMinutes: number;
        }>
      >()
      .notNull()
      .default([]),
    status: text('status').notNull().default('dispatched'), // dispatched | en_route | arrived | resolved | cancelled
    controlRoomNotes: text('control_room_notes').default(''),
    resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_emergency_dispatches_status').on(table.status),
    index('idx_emergency_dispatches_user').on(table.triggeredByUserId),
    index('idx_emergency_dispatches_created').on(table.createdAt),
  ]
);

// 11. Invoices & 8 Separate Finance Ledgers
export const invoices = pgTable('invoices', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceNumber: text('invoice_number').notNull().unique(),
  bookingId: uuid('booking_id')
    .references(() => bookings.id)
    .notNull(),
  issuerName: text('issuer_name').notNull().default('Karncare Marketplace & Operating Partner'),
  issuerGstin: text('issuer_gstin').notNull().default('29AAKCK4829L1Z5'),
  serviceFeePaise: integer('service_fee_paise').notNull(),
  travelFeePaise: integer('travel_fee_paise').notNull().default(0),
  platformFeePaise: integer('platform_fee_paise').notNull().default(0),
  discountPaise: integer('discount_paise').notNull().default(0),
  gstPaise: integer('gst_paise').notNull().default(0),
  totalPaise: integer('total_paise').notNull(),
  paymentStatus: text('payment_status').notNull().default('paid'),
  issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
});

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ledgerType: text('ledger_type').notNull(), // customer_payment | customer_service_credit | staff_earnings | provider_settlement | vendor_commission | platform_revenue | refund | referral_reward
    bookingId: uuid('booking_id').references(() => bookings.id),
    accountId: text('account_id').notNull(), // KARNCARE ID (KCU-, KCS-, KCV-, PLATFORM)
    direction: text('direction').notNull(), // credit | debit
    amountPaise: integer('amount_paise').notNull(),
    description: text('description').notNull(),
    makerCheckerStatus: text('maker_checker_status').notNull().default('approved'), // pending_checker | approved | rejected
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_ledger_type').on(table.ledgerType)]
);

// 12. Referral Engine
export const referralEvents = pgTable(
  'referral_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    referrerUserId: uuid('referrer_user_id')
      .references(() => users.id)
      .notNull(),
    referralCode: text('referral_code'),
    refereeUserId: uuid('referee_user_id').references(() => users.id),
    refereeName: text('referee_name').notNull(),
    refereeMobile: text('referee_mobile'),
    refereeRole: text('referee_role').notNull(),
    referralType: text('referral_type').notNull(), // customer_to_customer | staff_to_staff | staff_to_customer | vendor_to_customer | doctor_attribution
    qualifyingBookingId: uuid('qualifying_booking_id').references(() => bookings.id),
    status: text('status').notNull().default('registered'), // registered | verified | qualified_booking | reward_approved | paid | rejected
    rejectionReason: text('rejection_reason'),
    rewardPaise: integer('reward_paise').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_referral_events_referrer').on(table.referrerUserId),
    index('idx_referral_events_referee').on(table.refereeUserId),
    index('idx_referral_events_code').on(table.referralCode),
    index('idx_referral_events_status').on(table.status),
  ]
);

export const referralRewards = pgTable(
  'referral_rewards',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    referralEventId: uuid('referral_event_id')
      .references(() => referralEvents.id)
      .notNull()
      .unique(),
    referrerUserId: uuid('referrer_user_id')
      .references(() => users.id)
      .notNull(),
    refereeUserId: uuid('referee_user_id').references(() => users.id),
    bookingId: uuid('booking_id')
      .references(() => bookings.id)
      .notNull(),
    rewardCode: text('reward_code').notNull().unique(),
    referralType: text('referral_type').notNull(),
    grossRewardPaise: integer('gross_reward_paise').notNull(),
    currency: text('currency').notNull().default('INR'),
    eligibilityReason: text('eligibility_reason').notNull(),
    status: text('status').notNull().default('credited'), // pending_review | approved | credited | rejected | reversed
    ledgerEntryId: uuid('ledger_entry_id').references(() => ledgerEntries.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    creditedAt: timestamp('credited_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_referral_rewards_referrer').on(table.referrerUserId),
    index('idx_referral_rewards_booking').on(table.bookingId),
    index('idx_referral_rewards_status').on(table.status),
  ]
);

// 13. Complaints (Strict Due-Process Workflow) & Reviews
export const complaints = pgTable('complaints', {
  id: uuid('id').defaultRandom().primaryKey(),
  complaintCode: text('complaint_code').notNull().unique(),
  bookingId: uuid('booking_id').references(() => bookings.id),
  reporterUserId: uuid('reporter_user_id')
    .references(() => users.id)
    .notNull(),
  accusedStaffId: uuid('accused_staff_id').references(() => staffProfiles.id),
  category: text('category').notNull(),
  severity: text('severity').notNull().default('standard'), // standard | serious_violation
  description: text('description').notNull(),
  workflowStep: text('workflow_step').notNull().default('complaint_logged'), // complaint_logged | alert_sent | patient_safety_check | evidence_preserved | staff_response | investigation | decision | appeal_resolution
  staffResponse: text('staff_response').default(''),
  decisionAction: text('decision_action').notNull().default('pending'), // pending | warning | retraining | temp_restriction | suspension | termination | lawful_recovery | police_referral
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    bookingId: uuid('booking_id')
      .references(() => bookings.id)
      .notNull(),
    authorUserId: uuid('author_user_id')
      .references(() => users.id)
      .notNull(),
    staffId: uuid('staff_id').references(() => staffProfiles.id),
    providerId: uuid('provider_id').references(() => providers.id),
    serviceId: uuid('service_id').references(() => services.id),
    rating: integer('rating').notNull(),
    staffRating: integer('staff_rating'),
    serviceRating: integer('service_rating').notNull().default(5),
    punctualityRating: integer('punctuality_rating').notNull().default(5),
    reviewTags: jsonb('review_tags').$type<string[]>().notNull().default([]),
    comment: text('comment').notNull().default(''),
    isVerifiedCompleted: boolean('is_verified_completed').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_reviews_booking').on(table.bookingId),
    index('idx_reviews_staff').on(table.staffId),
    index('idx_reviews_author').on(table.authorUserId),
  ]
);

// 13b. Health Insurance Policies & Digital Claims
export const insurancePolicies = pgTable(
  'insurance_policies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    policyCode: text('policy_code').notNull().unique(),
    customerUserId: uuid('customer_user_id')
      .references(() => users.id)
      .notNull(),
    patientId: uuid('patient_id').references(() => patientProfiles.id),
    insurerName: text('insurer_name').notNull(),
    planName: text('plan_name').notNull(),
    policyNumber: text('policy_number').notNull(),
    memberId: text('member_id').notNull().default(''),
    tpaName: text('tpa_name').notNull().default('Medi Assist TPA'),
    coverageLimitPaise: integer('coverage_limit_paise').notNull().default(50000000),
    remainingLimitPaise: integer('remaining_limit_paise').notNull().default(50000000),
    coveredCategories: jsonb('covered_categories')
      .$type<string[]>()
      .notNull()
      .default(['shift_care', 'one_time_visit', 'package', 'equipment_rental', 'ambulance']),
    validFrom: text('valid_from').notNull(),
    validUntil: text('valid_until').notNull(),
    verificationStatus: text('verification_status').notNull().default('verified'), // verified | pending_tpa_check | expired
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_insurance_policies_user').on(table.customerUserId),
    index('idx_insurance_policies_status').on(table.verificationStatus),
  ]
);

export const insuranceClaims = pgTable(
  'insurance_claims',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    claimCode: text('claim_code').notNull().unique(),
    policyId: uuid('policy_id')
      .references(() => insurancePolicies.id)
      .notNull(),
    bookingId: uuid('booking_id')
      .references(() => bookings.id)
      .notNull(),
    invoiceId: uuid('invoice_id').references(() => invoices.id),
    customerUserId: uuid('customer_user_id')
      .references(() => users.id)
      .notNull(),
    claimType: text('claim_type').notNull().default('domiciliary_nursing'), // domiciliary_nursing | post_hospitalization | cashless_reimbursement | medical_equipment
    diagnosisOrCareSummary: text('diagnosis_or_care_summary').notNull(),
    claimedAmountPaise: integer('claimed_amount_paise').notNull(),
    approvedAmountPaise: integer('approved_amount_paise').notNull().default(0),
    status: text('status').notNull().default('submitted'), // submitted | under_tpa_review | approved | settled | rejected
    tpaReference: text('tpa_reference').notNull().default(''),
    reviewerNotes: text('reviewer_notes').notNull().default(''),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).defaultNow().notNull(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_insurance_claims_user').on(table.customerUserId),
    index('idx_insurance_claims_policy').on(table.policyId),
    index('idx_insurance_claims_booking').on(table.bookingId),
    index('idx_insurance_claims_status').on(table.status),
  ]
);

// 13c. Patient Medical Records (Lab Reports & Prescriptions Vault)
export const medicalRecords = pgTable(
  'medical_records',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recordCode: text('record_code').notNull().unique(),
    customerUserId: uuid('customer_user_id')
      .references(() => users.id)
      .notNull(),
    patientId: uuid('patient_id').references(() => patientProfiles.id),
    bookingId: uuid('booking_id').references(() => bookings.id),
    recordType: text('record_type').notNull(), // lab_report | prescription
    title: text('title').notNull(),
    issuerName: text('issuer_name').notNull(),
    recordDate: text('record_date').notNull(), // YYYY-MM-DD
    clinicalNotes: text('clinical_notes').notNull().default(''),
    originalFileName: text('original_file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSizeBytes: integer('file_size_bytes').notNull(),
    storageBackend: text('storage_backend').notNull().default('cloud_sql_vault'), // firebase_storage | cloud_sql_vault
    storagePath: text('storage_path').notNull().unique(),
    encryptedPayload: text('encrypted_payload'),
    sha256Checksum: text('sha256_checksum').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_medical_records_user').on(table.customerUserId),
    index('idx_medical_records_patient').on(table.patientId),
    index('idx_medical_records_type').on(table.recordType),
    index('idx_medical_records_date').on(table.recordDate),
  ]
);

// 13d. Daily Medication Reminders (Linked to Prescriptions + Medicine Box Camera Photo URI + Refill Tracker)
export const medicationReminders = pgTable(
  'medication_reminders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    reminderCode: text('reminder_code').notNull().unique(),
    customerUserId: uuid('customer_user_id')
      .references(() => users.id)
      .notNull(),
    patientId: uuid('patient_id').references(() => patientProfiles.id),
    medicalRecordId: uuid('medical_record_id').references(() => medicalRecords.id),
    medicationName: text('medication_name').notNull(),
    dosageInstructions: text('dosage_instructions').notNull().default(''),
    reminderTimes: jsonb('reminder_times').$type<string[]>().notNull().default(['08:00']),
    frequencyLabel: text('frequency_label').notNull().default('once_daily'), // once_daily | twice_daily | thrice_daily | custom_daily
    boxPhotoUri: text('box_photo_uri').notNull().default(''),
    stockUnitsRemaining: doublePrecision('stock_units_remaining'),
    packSizeUnits: doublePrecision('pack_size_units'),
    unitsPerDose: doublePrecision('units_per_dose').notNull().default(1),
    refillAlertDaysBefore: integer('refill_alert_days_before').notNull().default(3),
    stockUpdatedAt: timestamp('stock_updated_at', { withTimezone: true }),
    isActive: boolean('is_active').notNull().default(true),
    lastTakenAt: timestamp('last_taken_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_medication_reminders_user').on(table.customerUserId),
    index('idx_medication_reminders_rx').on(table.medicalRecordId),
    index('idx_medication_reminders_active').on(table.isActive),
  ]
);

// 14. Immutable Audit Logs & Notifications
export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorUserId: uuid('actor_user_id').references(() => users.id),
  actorKarncareId: text('actor_karncare_id').notNull().default('SYSTEM'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .references(() => users.id)
    .notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  category: text('category').notNull().default('general'),
  isRead: boolean('is_read').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

// 15. Real-Time Care Coordinator Chat Messages
export const careCoordinatorMessages = pgTable(
  'care_coordinator_messages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    customerUserId: uuid('customer_user_id')
      .references(() => users.id)
      .notNull(),
    bookingId: uuid('booking_id').references(() => bookings.id),
    coordinatorId: text('coordinator_id').notNull().default('KCO-100001'),
    coordinatorName: text('coordinator_name').notNull().default('Meera Krishnan · Senior Care Coordinator'),
    senderUserId: uuid('sender_user_id').references(() => users.id),
    senderRole: text('sender_role').notNull().default('customer'), // customer | coordinator | operations
    senderName: text('sender_name').notNull(),
    messageText: text('message_text').notNull(),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_coord_msg_customer').on(table.customerUserId),
    index('idx_coord_msg_booking').on(table.bookingId),
    index('idx_coord_msg_created').on(table.createdAt),
  ]
);

// Drizzle Relations
export const usersRelations = relations(users, ({ many }) => ({
  patients: many(patientProfiles),
  bookings: many(bookings),
  agreementAcceptances: many(agreementAcceptances),
}));

export const bookingsRelations = relations(bookings, ({ one }) => ({
  customer: one(users, { fields: [bookings.customerUserId], references: [users.id] }),
  patient: one(patientProfiles, { fields: [bookings.patientId], references: [patientProfiles.id] }),
  staff: one(staffProfiles, { fields: [bookings.assignedStaffId], references: [staffProfiles.id] }),
  provider: one(providers, { fields: [bookings.providerId], references: [providers.id] }),
  service: one(services, { fields: [bookings.serviceId], references: [services.id] }),
}));
