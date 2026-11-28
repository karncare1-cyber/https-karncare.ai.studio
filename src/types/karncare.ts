export type LanguageCode = 'en' | 'kn' | 'hi' | 'ta' | 'te' | 'ml';

export const SUPPORTED_UI_LANGUAGES: ReadonlyArray<{
  code: LanguageCode;
  label: string;
  englishName: string;
}> = [
  { code: 'en', label: 'English', englishName: 'English' },
  { code: 'kn', label: 'ಕನ್ನಡ', englishName: 'Kannada' },
  { code: 'hi', label: 'हिन्दी', englishName: 'Hindi' },
  { code: 'ta', label: 'தமிழ்', englishName: 'Tamil' },
  { code: 'te', label: 'తెలుగు', englishName: 'Telugu' },
  { code: 'ml', label: 'മലയാളം', englishName: 'Malayalam' },
];

export const CANONICAL_SPOKEN_LANGUAGES: readonly string[] = [
  'Kannada',
  'English',
  'Hindi',
  'Tamil',
  'Telugu',
  'Malayalam',
  'Tulu',
  'Marathi',
  'Konkani',
  'Urdu',
];

export type UserRole =
  | 'customer'
  | 'family_member'
  | 'staff'
  | 'doctor'
  | 'agency'
  | 'hospital'
  | 'clinic'
  | 'pharmacy'
  | 'vendor'
  | 'ambulance'
  | 'operations'
  | 'super_admin';

export interface MarketplaceProvider {
  id: string;
  providerCode: string;
  providerType: string;
  name: string;
  registrationNumber: string;
  licenceType: string;
  locality: string;
  city: string;
  lat: number;
  lng: number;
  languages: string[];
  specialties: string[];
  basePricePaise: number;
  travelFeePaise: number;
  commissionRateBps: number;
  ratingAvg: number;
  ratingCount: number;
  isVerified: boolean;
  avatarUrl: string | null;
  catalogItems: Array<{ sku: string; name: string; pricePaise: number; stock: number; requiresRx: boolean }>;
}

export interface MarketplaceStaff {
  id: string;
  agencyId: string | null;
  staffCode: string;
  fullName: string;
  category: string;
  qualification: string;
  nursingCouncilRegNo: string | null;
  experienceYears: number;
  skills: string[];
  languages: string[];
  serviceArea: string;
  city: string;
  lat: number;
  lng: number;
  shift8hPaise: number;
  shift10hPaise: number;
  shift12hPaise: number;
  shift24hPaise: number;
  oneTimeVisitPaise: number;
  ratingAvg: number;
  ratingCount: number;
  availabilityStatus: string;
  verificationStatus: string;
  avatarUrl: string | null;
}

export interface MarketplaceService {
  id: string;
  code: string;
  title: string;
  category: string;
  description: string;
  allowedStaffCategories: string[];
  durationHours: number | null;
  basePricePaise: number;
  travelFeePaise: number;
  platformFeePaise: number;
  gstBps: number;
  isPackage: boolean;
  packageComponents: Array<{ stage: string; providerType: string; scope: string; pricePaise: number }>;
}

export interface AgreementRecord {
  id: string;
  role: string;
  version: string;
  titleEn: string;
  titleKn: string;
  titleHi: string;
  bodyEn: string;
  bodyKn: string;
  bodyHi: string;
}

export interface KarncareUser {
  id: string;
  uid: string;
  karncareId: string;
  fullName: string;
  email: string;
  mobile: string;
  mobileVerified: boolean;
  role: UserRole;
  preferredLanguage: LanguageCode;
  verificationStatus: string;
  isActive: boolean;
  referralCode: string;
  referredByCode?: string | null;
}

export interface StaffDocumentRecord {
  id: string;
  staffId: string;
  uploadedByUserId: string;
  documentType: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  storageBucket: string;
  storagePath: string;
  sha256Checksum: string;
  verificationStatus: 'pending_admin_review' | 'approved' | 'rejected';
  reviewedByUserId: string | null;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface ReferralRewardRecord {
  id: string;
  referralEventId: string;
  referrerUserId: string;
  refereeUserId: string | null;
  bookingId: string;
  rewardCode: string;
  referralType: string;
  grossRewardPaise: number;
  currency: string;
  eligibilityReason: string;
  status: string;
  ledgerEntryId: string | null;
  createdAt: string;
  creditedAt: string | null;
}

export interface IncidentReportRecord {
  id: string;
  reportCode: string;
  staffId: string;
  reportedByUserId: string;
  bookingId: string | null;
  dutySessionId: string | null;
  emergencyAlertId: string | null;
  incidentType: string;
  severity: string;
  incidentTime: string;
  lat: number;
  lng: number;
  gpsAccuracyMeters: number | null;
  locationSummary: string | null;
  description: string;
  immediateActionTaken: string | null;
  status: string;
  createdAt: string;
}

export interface StaffShiftRequestRecord {
  id: string;
  requestCode: string;
  staffId: string;
  requestedByUserId: string;
  requestType: 'shift_slot' | 'day_off';
  requestDate: string;
  shiftSlot: string;
  startTime: string;
  endTime: string;
  reason: string;
  status: 'pending_approval' | 'approved' | 'rejected' | 'cancelled';
  reviewedByUserId: string | null;
  reviewNotes: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface EmergencyResponderOption {
  code: string;
  name: string;
  responderType: string;
  specialtyOrQualification: string;
  locality: string;
  distanceKm: number;
  etaMinutes: number;
  availabilityStatus?: string;
}

export interface EmergencyDispatchRecord {
  id: string;
  dispatchCode: string;
  triggeredByUserId: string | null;
  triggeredByKarncareId: string;
  dispatchMode: 'ambulance_dispatch' | 'nearby_responders';
  emergencyCategory: string;
  serviceArea: string;
  lat: number;
  lng: number;
  gpsAccuracyMeters: number | null;
  locationSource: string;
  callerPhone: string | null;
  notes: string | null;
  assignedProviderId: string | null;
  assignedProviderCode: string | null;
  assignedProviderName: string | null;
  nearestDistanceKm: number | null;
  estimatedEtaMinutes: number | null;
  notifiedResponders: Array<{
    code: string;
    name: string;
    responderType: string;
    locality: string;
    distanceKm: number;
    etaMinutes: number;
  }>;
  status: 'dispatched' | 'en_route' | 'arrived' | 'resolved' | 'cancelled';
  controlRoomNotes: string | null;
  resolvedByUserId: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export const SHIFT_SLOT_OPTIONS = [
  { id: 'morning_8h', label: 'Morning 8h Shift', startTime: '07:00', endTime: '15:00' },
  { id: 'day_12h', label: 'Day 12h Shift', startTime: '08:00', endTime: '20:00' },
  { id: 'night_12h', label: 'Night 12h Shift', startTime: '20:00', endTime: '08:00' },
  { id: 'full_day_24h', label: '24-Hour Rotation', startTime: '08:00', endTime: '08:00' },
  { id: 'full_day_off', label: 'Full Day Off', startTime: '00:00', endTime: '23:59' },
] as const;

export interface ReviewRecord {
  id: string;
  bookingId: string;
  authorUserId: string;
  staffId: string | null;
  providerId: string | null;
  serviceId: string | null;
  rating: number;
  staffRating: number | null;
  serviceRating: number;
  punctualityRating: number;
  reviewTags: string[];
  comment: string;
  isVerifiedCompleted: boolean;
  createdAt: string;
}

export const REVIEW_FEEDBACK_TAGS = [
  'Punctual Arrival',
  'Sterile Hygiene',
  'Compassionate Care',
  'Clear Communication',
  'Vitals Tracked Accurately',
  'Smooth Equipment Setup',
] as const;

export interface InsurancePolicyRecord {
  id: string;
  policyCode: string;
  customerUserId: string;
  patientId: string | null;
  insurerName: string;
  planName: string;
  policyNumber: string;
  memberId: string;
  tpaName: string;
  coverageLimitPaise: number;
  remainingLimitPaise: number;
  coveredCategories: string[];
  validFrom: string;
  validUntil: string;
  verificationStatus: 'verified' | 'pending_tpa_check' | 'expired';
  createdAt: string;
}

export interface InsuranceClaimRecord {
  id: string;
  claimCode: string;
  policyId: string;
  bookingId: string;
  invoiceId: string | null;
  customerUserId: string;
  claimType: string;
  diagnosisOrCareSummary: string;
  claimedAmountPaise: number;
  approvedAmountPaise: number;
  status: 'submitted' | 'under_tpa_review' | 'approved' | 'settled' | 'rejected';
  tpaReference: string;
  reviewerNotes: string;
  reviewedByUserId: string | null;
  submittedAt: string;
  reviewedAt: string | null;
}

export const INSURANCE_COVERAGE_CATALOG = [
  {
    category: 'shift_care',
    label: 'Home Nursing & 12h/24h Shift Care',
    coverageRate: 'Up to 90% under Domiciliary / Post-Hospitalization Rider',
    requiredDocs: 'GST Tax Invoice + Nursing Attendance Log',
  },
  {
    category: 'one_time_visit',
    label: 'Doctor Home Consultations & Clinical Nurse Visits',
    coverageRate: 'Up to 80% under OPD / Post-Op Follow-Up Benefit',
    requiredDocs: 'GST Tax Invoice + KMC/KNC Clinician Summary',
  },
  {
    category: 'package',
    label: 'Hospital-to-Home Recovery Packages',
    coverageRate: '100% Cashless / Reimbursement up to Sub-Limit',
    requiredDocs: 'Discharge Summary + Package GST Tax Invoice',
  },
  {
    category: 'equipment_rental',
    label: 'Medical Equipment Rentals (Oxygen, ICU Bed)',
    coverageRate: 'Up to 85% with Doctor Prescription',
    requiredDocs: 'Doctor Prescription + CDSCO Vendor GST Invoice',
  },
  {
    category: 'ambulance',
    label: 'Emergency & ALS Ambulance Transport',
    coverageRate: '100% up to ₹5,000 per hospitalization event',
    requiredDocs: 'Ambulance Dispatch Trip Sheet + GST Receipt',
  },
  {
    category: 'pharmacy_order',
    label: 'Prescribed Pharmacy & Surgical Consumables',
    coverageRate: 'Up to 75% (60-day post-discharge window)',
    requiredDocs: 'Valid Prescription + Form 20/21 Pharmacy Invoice',
  },
] as const;

export interface MedicalRecordItem {
  id: string;
  recordCode: string;
  customerUserId: string;
  patientId: string | null;
  bookingId: string | null;
  recordType: 'lab_report' | 'prescription';
  title: string;
  issuerName: string;
  recordDate: string;
  clinicalNotes: string;
  originalFileName: string;
  mimeType: string;
  fileSizeBytes: number;
  storageBackend: 'firebase_storage' | 'cloud_sql_vault';
  sha256Checksum: string;
  createdAt: string;
}

export interface MedicationReminderRecord {
  id: string;
  reminderCode: string;
  customerUserId: string;
  patientId: string | null;
  medicalRecordId: string | null;
  medicationName: string;
  dosageInstructions: string;
  reminderTimes: string[];
  frequencyLabel: 'once_daily' | 'twice_daily' | 'thrice_daily' | 'custom_daily';
  boxPhotoUri: string;
  stockUnitsRemaining: number | null;
  packSizeUnits: number | null;
  unitsPerDose: number;
  refillAlertDaysBefore: number;
  stockUpdatedAt: string | null;
  isActive: boolean;
  lastTakenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CareGuideChapter {
  timestampSec: number;
  title: string;
  caption: string;
  visualCue: string;
}

export interface CareGuideItem {
  id: string;
  code: string;
  title: string;
  category:
    | 'wound_care'
    | 'vitals_monitoring'
    | 'mobility_transfer'
    | 'diabetes_care'
    | 'general_nursing'
    | 'respiratory_care';
  categoryLabel: string;
  difficulty: 'Essential' | 'Intermediate';
  durationSeconds: number;
  durationLabel: string;
  instructor: string;
  summary: string;
  suppliesNeeded: string[];
  safetyEscalationNote: string;
  chapters: CareGuideChapter[];
}

export interface CareCoordinatorMessageRecord {
  id: string;
  customerUserId: string;
  bookingId: string | null;
  coordinatorId: string;
  coordinatorName: string;
  senderUserId: string | null;
  senderRole: 'customer' | 'coordinator' | 'operations';
  senderName: string;
  messageText: string;
  isRead: boolean;
  createdAt: string;
}

export interface WorkspaceData {
  currentUser: KarncareUser;
  users: KarncareUser[];
  patients: any[];
  familyAccess: any[];
  bookings: any[];
  dutySessions: any[];
  replacementRequests: any[];
  emergencyAlerts: any[];
  emergencyDispatches: EmergencyDispatchRecord[];
  invoices: any[];
  ledgerEntries: any[];
  referralEvents: any[];
  referralRewards: ReferralRewardRecord[];
  complaints: any[];
  auditLogs: any[];
  agreementAcceptances: any[];
  reviews: ReviewRecord[];
  staffDocuments: StaffDocumentRecord[];
  incidentReports: IncidentReportRecord[];
  staffShiftRequests: StaffShiftRequestRecord[];
  insurancePolicies: InsurancePolicyRecord[];
  insuranceClaims: InsuranceClaimRecord[];
  medicalRecords: MedicalRecordItem[];
  medicationReminders: MedicationReminderRecord[];
  careCoordinatorMessages?: CareCoordinatorMessageRecord[];
}

export interface ServiceAreaOption {
  id: string;
  name: string;
  city: string;
  state: string;
  label: string;
  lat: number;
  lng: number;
}

export const SERVICE_AREAS: ServiceAreaOption[] = [
  {
    id: 'blr-indiranagar',
    name: 'Indiranagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    label: 'Indiranagar, Bengaluru',
    lat: 12.9784,
    lng: 77.6408,
  },
  {
    id: 'blr-koramangala',
    name: 'Koramangala',
    city: 'Bengaluru',
    state: 'Karnataka',
    label: 'Koramangala, Bengaluru',
    lat: 12.9352,
    lng: 77.6245,
  },
  {
    id: 'blr-jayanagar',
    name: 'Jayanagar',
    city: 'Bengaluru',
    state: 'Karnataka',
    label: 'Jayanagar, Bengaluru',
    lat: 12.9308,
    lng: 77.5838,
  },
  {
    id: 'blr-hsr',
    name: 'HSR Layout',
    city: 'Bengaluru',
    state: 'Karnataka',
    label: 'HSR Layout, Bengaluru',
    lat: 12.9121,
    lng: 77.6446,
  },
  {
    id: 'blr-whitefield',
    name: 'Whitefield',
    city: 'Bengaluru',
    state: 'Karnataka',
    label: 'Whitefield, Bengaluru',
    lat: 12.9698,
    lng: 77.75,
  },
  {
    id: 'blr-malleswaram',
    name: 'Malleswaram',
    city: 'Bengaluru',
    state: 'Karnataka',
    label: 'Malleswaram, Bengaluru',
    lat: 13.0031,
    lng: 77.5643,
  },
  {
    id: 'mys-vijayanagar',
    name: 'Vijayanagar',
    city: 'Mysuru',
    state: 'Karnataka',
    label: 'Vijayanagar, Mysuru',
    lat: 12.3335,
    lng: 76.6143,
  },
  {
    id: 'mng-kadri',
    name: 'Kadri',
    city: 'Mangaluru',
    state: 'Karnataka',
    label: 'Kadri, Mangaluru',
    lat: 12.8891,
    lng: 74.8559,
  },
];

export const BENGALURU_LOCALITIES: Array<{ name: string; lat: number; lng: number }> = SERVICE_AREAS.filter(
  (area) => area.city === 'Bengaluru'
).map(({ name, lat, lng }) => ({ name, lat, lng }));

export function formatPaise(paise: number): string {
  const inr = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(inr);
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export function findNearestServiceArea(
  lat: number,
  lng: number
): { area: ServiceAreaOption; distanceKm: number; withinServiceHub: boolean } {
  let nearest = SERVICE_AREAS[0];
  let minDistance = haversineKm(lat, lng, nearest.lat, nearest.lng);
  for (const area of SERVICE_AREAS.slice(1)) {
    const dist = haversineKm(lat, lng, area.lat, area.lng);
    if (dist < minDistance) {
      nearest = area;
      minDistance = dist;
    }
  }
  return {
    area: nearest,
    distanceKm: minDistance,
    withinServiceHub: minDistance <= 45,
  };
}

export interface AdminAnalyticsPayload {
  generatedAt: string;
  filterStatus: string;
  summary: {
    totalBookings: number;
    completedBookings: number;
    activeBookings: number;
    grossRevenuePaise: number;
    platformRevenuePaise: number;
    totalStaffCount: number;
    verifiedStaffCount: number;
    activeStaffCount: number;
    availableStaffCount: number;
    offDutyStaffCount: number;
    replacementPendingStaffCount: number;
    activeSosCount: number;
  };
  bookingTrends: Array<{
    date: string;
    label: string;
    totalBookings: number;
    completedBookings: number;
    activeBookings: number;
    grossRevenuePaise: number;
    grossRevenueInr: number;
    platformRevenuePaise: number;
    platformRevenueInr: number;
  }>;
  bookingsByLocality: Array<{
    locality: string;
    bookingsCount: number;
    completedBookings: number;
    grossRevenuePaise: number;
    grossRevenueInr: number;
  }>;
  revenueByLedger: Array<{
    ledgerType: string;
    label: string;
    entryCount: number;
    totalPaise: number;
    totalInr: number;
    pendingCheckerCount: number;
  }>;
  staffByCategory: Array<{
    category: string;
    label: string;
    totalCount: number;
    verifiedCount: number;
    onDutyCount: number;
    availableCount: number;
    offDutyCount: number;
    replacementPendingCount: number;
  }>;
}

export const STAFF_AVAILABILITY_LABELS: Record<string, string> = {
  on_duty: 'On-Duty',
  off_duty: 'Off-Duty',
  available: 'Available',
  replacement_pending: 'Replacement Pending',
  suspended: 'Suspended',
};

export const STAFF_CATEGORY_LABELS: Record<string, string> = {
  caretaker: 'Home Caretaker (Non-Medical)',
  trained_caregiver: 'Trained Caregiver (Non-Medical)',
  anm: 'ANM Auxiliary Nurse',
  gnm: 'GNM Diploma Nurse',
  bsc_nursing: 'BSc Nursing (Registered Nurse)',
  registered_nurse: 'Registered Nurse',
};

export const I18N: Record<LanguageCode, {
  heroTitle: string;
  heroSubtitle: string;
  searchPlaceholder: string;
  bookNow: string;
  duty24hBanner: string;
  sosTitle: string;
  verifiedCaregiverLabel: string;
  pendingVerificationLabel: string;
  yrsExpShort: string;
  allLanguagesLabel: string;
}> = {
  en: {
    heroTitle: 'Verified Home Healthcare & Clinical Coordination Across Bengaluru',
    heroSubtitle: 'Discover licensed nurses, trained caretakers, KMC-registered doctors, hospitals, pharmacies, medical equipment, and ambulance partners with strict 24-hour duty governance.',
    searchPlaceholder: 'Search nurse, caretaker, doctor, pharmacy, or locality...',
    bookNow: 'Book Care',
    duty24hBanner: '24-Hour Assignment Active — Operations-Governed Handover Required',
    sosTitle: 'Staff Emergency SOS (112 / 108)',
    verifiedCaregiverLabel: 'Verified Caregiver',
    pendingVerificationLabel: 'Verification Pending',
    yrsExpShort: 'yrs exp',
    allLanguagesLabel: 'All Languages',
  },
  kn: {
    heroTitle: 'ಬೆಂಗಳೂರಿನಾದ್ಯಂತ ಪರಿಶೀಲಿತ ಗೃಹ ಆರೋಗ್ಯ ಸೇವೆ ಮತ್ತು ಕ್ಲಿನಿಕಲ್ ಸಮನ್ವಯ',
    heroSubtitle: 'ಪರವಾನಗಿ ಪಡೆದ ನರ್ಸ್‌ಗಳು, ತರಬೇತಿ ಪಡೆದ ಕೇರ್‌ಟೇಕರ್‌ಗಳು, ವೈದ್ಯರು, ಆಸ್ಪತ್ರೆಗಳು, ಔಷಧಾಲಯಗಳು ಮತ್ತು ಆಂಬ್ಯುಲೆನ್ಸ್ ಸೇವೆಗಳನ್ನು ಸುರಕ್ಷಿತವಾಗಿ ಬುಕ್ ಮಾಡಿ.',
    searchPlaceholder: 'ನರ್ಸ್, ಕೇರ್‌ಟೇಕರ್, ವೈದ್ಯರು ಅಥವಾ ಪ್ರದೇಶ ಹುಡುಕಿ...',
    bookNow: 'ಸೇವೆ ಬುಕ್ ಮಾಡಿ',
    duty24hBanner: '24-ಗಂಟೆಗಳ ಕರ್ತವ್ಯ ಸಕ್ರಿಯವಾಗಿದೆ — ಆಪರೇಷನ್ಸ್ ಹಸ್ತಾಂತರ ಅಗತ್ಯ',
    sosTitle: 'ಸಿಬ್ಬಂದಿ ತುರ್ತು SOS (112 / 108)',
    verifiedCaregiverLabel: 'ಪರಿಶೀಲಿತ ಕೇರ್‌ಗಿವರ್',
    pendingVerificationLabel: 'ಪರಿಶೀಲನೆ ಬಾಕಿ ಇದೆ',
    yrsExpShort: 'ವರ್ಷ ಅನುಭವ',
    allLanguagesLabel: 'ಎಲ್ಲಾ ಭಾಷೆಗಳು',
  },
  hi: {
    heroTitle: 'बेंगलुरु भर में सत्यापित होम हेल्थकेयर और क्लिनिकल समन्वय',
    heroSubtitle: 'लाइसेंस प्राप्त नर्स, प्रशिक्षित केयरटेकर, पंजीकृत डॉक्टर, अस्पताल, फार्मेसी, मेडिकल उपकरण और एम्बुलेंस पार्टनर बुक करें।',
    searchPlaceholder: 'नर्स, केयरटेकर, डॉक्टर, फार्मेसी या क्षेत्र खोजें...',
    bookNow: 'सेवा बुक करें',
    duty24hBanner: '24-घंटे की ड्यूटी सक्रिय — ऑपरेशंस हैंडओवर अनिवार्य',
    sosTitle: 'स्टाफ आपातकालीन SOS (112 / 108)',
    verifiedCaregiverLabel: 'सत्यापित केयरगिवर',
    pendingVerificationLabel: 'सत्यापन लंबित',
    yrsExpShort: 'वर्ष अनुभव',
    allLanguagesLabel: 'सभी भाषाएँ',
  },
  ta: {
    heroTitle: 'பெங்களூரு முழுவதும் சரிபார்க்கப்பட்ட வீட்டு சுகாதாரம் மற்றும் மருத்துவ ஒருங்கிணைப்பு',
    heroSubtitle: 'உரிமம் பெற்ற செவிலியர்கள், பயிற்சி பெற்ற பராமரிப்பாளர்கள், மருத்துவர்கள், மருத்துவமனைகள், மருந்தகங்கள் மற்றும் ஆம்புலன்ஸ் சேவைகளைப் பாதுகாப்பாக முன்பதிவு செய்யுங்கள்.',
    searchPlaceholder: 'செவிலியர், பராமரிப்பாளர், மருத்துவர் அல்லது பகுதியைத் தேடுங்கள்...',
    bookNow: 'சேவை முன்பதிவு',
    duty24hBanner: '24-மணி நேரப் பணி செயல்பாட்டில் உள்ளது — செயல்பாட்டு ஒப்படைப்பு அவசியம்',
    sosTitle: 'பணியாளர் அவசர SOS (112 / 108)',
    verifiedCaregiverLabel: 'சரிபார்க்கப்பட்ட பராமரிப்பாளர்',
    pendingVerificationLabel: 'சரிபார்ப்பு நிலுவையில்',
    yrsExpShort: 'ஆண்டு அனுபவம்',
    allLanguagesLabel: 'அனைத்து மொழிகளும்',
  },
  te: {
    heroTitle: 'బెంగళూరు అంతటా ధృవీకరించబడిన గృహ ఆరోగ్య సేవ మరియు క్లినికల్ సమన్వయం',
    heroSubtitle: 'లైసెన్స్ పొందిన నర్సులు, శిక్షణ పొందిన కేర్‌టేకర్లు, వైద్యులు, ఆసుపత్రులు, ఫార్మసీలు మరియు అంబులెన్స్ సేవలను సురక్షితంగా బుక్ చేసుకోండి.',
    searchPlaceholder: 'నర్స్, కేర్‌టేకర్, వైద్యుడు లేదా ప్రాంతాన్ని వెతకండి...',
    bookNow: 'సేవ బుక్ చేయండి',
    duty24hBanner: '24-గంటల డ్యూటీ సక్రియంగా ఉంది — ఆపరేషన్స్ హ్యాండోవర్ అవసరం',
    sosTitle: 'సిబ్బంది అత్యవసర SOS (112 / 108)',
    verifiedCaregiverLabel: 'ధృవీకరించబడిన కేర్‌గివర్',
    pendingVerificationLabel: 'ధృవీకరణ పెండింగ్‌లో ఉంది',
    yrsExpShort: 'సం. అనుభవం',
    allLanguagesLabel: 'అన్ని భాషలు',
  },
  ml: {
    heroTitle: 'ബെംഗളൂരുവിലുടനീളം പരിശോധിച്ച ഗൃഹാരോഗ്യ പരിചരണവും ക്ലിനിക്കൽ ഏകോപനവും',
    heroSubtitle: 'ലൈസൻസുള്ള നഴ്സുമാർ, പരിശീലനം ലഭിച്ച കെയർടേക്കർമാർ, ഡോക്ടർമാർ, ആശുപത്രികൾ, ഫാർമസികൾ, ആംബുലൻസ് സേവനങ്ങൾ എന്നിവ ബുക്ക് ചെയ്യുക.',
    searchPlaceholder: 'നഴ്സ്, കെയർടേക്കർ, ഡോക്ടർ അല്ലെങ്കിൽ സ്ഥലം തിരയുക...',
    bookNow: 'സേവനം ബുക്ക് ചെയ്യുക',
    duty24hBanner: '24-മണിക്കൂർ ഡ്യൂട്ടി സജീവമാണ് — ഓപ്പറേഷൻസ് കൈമാറ്റം നിർബന്ധമാണ്',
    sosTitle: 'സ്റ്റാഫ് എമർജൻസി SOS (112 / 108)',
    verifiedCaregiverLabel: 'പരിശോധിച്ച കെയർഗിവർ',
    pendingVerificationLabel: 'പരിശോധന തുടരുന്നു',
    yrsExpShort: 'വർഷം പരിചയം',
    allLanguagesLabel: 'എല്ലാ ഭാഷകളും',
  },
};
