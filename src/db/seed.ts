import { eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  agreements,
  auditLogs,
  bookings,
  complaints,
  dutySessions,
  invoices,
  ledgerEntries,
  patientProfiles,
  providers,
  referralEvents,
  referralRewards,
  replacementRequests,
  reviews,
  services,
  staffProfiles,
  staffShiftRequests,
  users,
} from './schema.ts';

let seedPromise: Promise<void> | null = null;
let seededDone = false;

export async function ensureSeeded(): Promise<void> {
  if (seededDone) return;
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      const existingProviders = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(providers);

      if ((existingProviders[0]?.count ?? 0) === 0) {
      // 1. System / Demo Baseline Users for Marketplace Entities
      const [sysCustomer, sysOps, sysStaffUser] = await db
        .insert(users)
        .values([
          {
            uid: 'seed-customer-bengaluru',
            karncareId: 'KCU-100001',
            fullName: 'Suresh Murthy',
            email: 'suresh.murthy@example.in',
            mobile: '+91-98450-33210',
            mobileVerified: true,
            role: 'customer',
            preferredLanguage: 'en',
            referralCode: 'KRN-SURESH01',
          },
          {
            uid: 'seed-ops-bengaluru',
            karncareId: 'KCO-100001',
            fullName: 'Priya Hegde (Bengaluru Control Room)',
            email: 'ops.bengaluru@karncare.in',
            mobile: '+91-80-4120-9000',
            mobileVerified: true,
            role: 'operations',
            preferredLanguage: 'en',
            referralCode: 'KRN-OPS01',
          },
          {
            uid: 'seed-staff-ananya',
            karncareId: 'KCS-100001',
            fullName: 'Ananya Deshmukh',
            email: 'ananya.rn@example.in',
            mobile: '+91-99001-44556',
            mobileVerified: true,
            role: 'staff',
            preferredLanguage: 'kn',
            referralCode: 'KRN-ANANYA01',
          },
        ])
        .onConflictDoNothing()
        .returning();

      // 2. Marketplace Providers (Agencies, Doctors, Hospitals, Clinics, Pharmacies, Equipment Vendors, Ambulances)
      const insertedProviders = await db
        .insert(providers)
        .values([
          {
            providerCode: 'KCA-100001',
            providerType: 'agency',
            name: 'Lavikarnshika Home Nursing Services LLP',
            registrationNumber: 'LLPIN-AAY-8492-KA',
            licenceType: 'Karnataka Private Medical Establishment & Nursing Bureau',
            locality: 'Indiranagar',
            city: 'Bengaluru',
            lat: 12.9784,
            lng: 77.6408,
            languages: ['English', 'Kannada', 'Hindi', 'Tamil'],
            specialties: ['24-Hour Post-Surgery Nursing', 'Elderly Bedridden Care', 'Tracheostomy & Catheter Care'],
            basePricePaise: 125000,
            travelFeePaise: 10000,
            commissionRateBps: 1200,
            ratingAvg: 492,
            ratingCount: 148,
            isVerified: true,
            avatarUrl: '/src/assets/images/hero_home_care_1795693516639.jpg',
          },
          {
            providerCode: 'KCA-100002',
            providerType: 'agency',
            name: 'Namma Care Nursing Bureau',
            registrationNumber: 'KPME-BLR-2024-319',
            licenceType: 'Registered Home Healthcare Agency',
            locality: 'Jayanagar',
            city: 'Bengaluru',
            lat: 12.9308,
            lng: 77.5838,
            languages: ['Kannada', 'English', 'Hindi'],
            specialties: ['12-Hour Geriatric Support', 'Stroke Recovery Caretakers', 'ANM Home Visits'],
            basePricePaise: 105000,
            travelFeePaise: 10000,
            commissionRateBps: 1400,
            ratingAvg: 478,
            ratingCount: 89,
            isVerified: true,
          },
          {
            providerCode: 'KCD-100001',
            providerType: 'doctor',
            name: 'Dr. Raghavendra Kulkarni (MD, Internal Medicine)',
            registrationNumber: 'KMC-89412',
            licenceType: 'Karnataka Medical Council Registered Physician',
            locality: 'Koramangala',
            city: 'Bengaluru',
            lat: 12.9352,
            lng: 77.6245,
            languages: ['English', 'Kannada', 'Hindi'],
            specialties: ['Home Physician Consultation', 'Geriatric Chronic Care', 'Post-Hospital Review'],
            basePricePaise: 150000,
            travelFeePaise: 20000,
            commissionRateBps: 1000,
            ratingAvg: 495,
            ratingCount: 210,
            isVerified: true,
            avatarUrl: '/src/assets/images/avatar_doctor_raghav_1795693517925.jpg',
          },
          {
            providerCode: 'KCD-100002',
            providerType: 'doctor',
            name: 'Dr. Meenakshi Rao (MBBS, Geriatrics)',
            registrationNumber: 'KMC-94105',
            licenceType: 'Karnataka Medical Council Registered Physician',
            locality: 'Malleswaram',
            city: 'Bengaluru',
            lat: 13.0031,
            lng: 77.5643,
            languages: ['Kannada', 'English', 'Telugu'],
            specialties: ['Elderly Home Assessment', 'Palliative Guidance', 'Diabetes & BP Management'],
            basePricePaise: 130000,
            travelFeePaise: 15000,
            commissionRateBps: 1000,
            ratingAvg: 488,
            ratingCount: 112,
            isVerified: true,
          },
          {
            providerCode: 'KCH-100001',
            providerType: 'hospital',
            name: 'Indiranagar Multi-Speciality & Recovery Hospital',
            registrationNumber: 'KPME-HOSP-BLR-092',
            licenceType: 'KPME Registered Multi-Speciality Hospital',
            locality: 'Indiranagar',
            city: 'Bengaluru',
            lat: 12.9719,
            lng: 77.6412,
            languages: ['English', 'Kannada', 'Hindi'],
            specialties: ['Orthopaedic Post-Op', 'Cardiology Step-Down', 'Hospital-to-Home Discharge'],
            basePricePaise: 250000,
            travelFeePaise: 0,
            commissionRateBps: 800,
            ratingAvg: 482,
            ratingCount: 310,
            isVerified: true,
          },
          {
            providerCode: 'KCH-100002',
            providerType: 'clinic',
            name: 'Jayanagar Geriatric & Wound Care Clinic',
            registrationNumber: 'KPME-CLN-BLR-441',
            licenceType: 'KPME Outpatient Clinic',
            locality: 'Jayanagar',
            city: 'Bengaluru',
            lat: 12.925,
            lng: 77.5938,
            languages: ['Kannada', 'English'],
            specialties: ['OPD Consultation', 'Diabetic Foot Care', 'ECG & Phlebotomy'],
            basePricePaise: 85000,
            travelFeePaise: 0,
            commissionRateBps: 1000,
            ratingAvg: 476,
            ratingCount: 94,
            isVerified: true,
          },
          {
            providerCode: 'KCV-100001',
            providerType: 'pharmacy',
            name: 'MedTrust Licensed Pharmacy Bengaluru',
            registrationNumber: 'KA-BLR-DRUG-20B-8812',
            licenceType: 'Form 20/21 Retail Drug Licence',
            locality: 'HSR Layout',
            city: 'Bengaluru',
            lat: 12.9121,
            lng: 77.6446,
            languages: ['English', 'Kannada', 'Hindi'],
            specialties: ['Prescription Home Delivery', 'Surgical Dressings', 'Insulin Cold-Chain'],
            basePricePaise: 45000,
            travelFeePaise: 5000,
            commissionRateBps: 1000,
            ratingAvg: 486,
            ratingCount: 175,
            isVerified: true,
            catalogItems: [
              { sku: 'MED-DRESS-01', name: 'Sterile Post-Op Dressing Kit (Pack of 5)', pricePaise: 65000, stock: 42, requiresRx: false },
              { sku: 'MED-GLUCO-02', name: 'Digital Glucometer + 50 Strips', pricePaise: 145000, stock: 18, requiresRx: false },
              { sku: 'MED-NEB-03', name: 'Prescribed Nebuliser Solution Box', pricePaise: 42000, stock: 30, requiresRx: true },
            ],
          },
          {
            providerCode: 'KCV-100002',
            providerType: 'equipment_vendor',
            name: 'Karnataka MedEquip Rentals & Sales',
            registrationNumber: 'GSTIN-29AABCK9102M1Z2',
            licenceType: 'CDSCO Registered Medical Device Vendor',
            locality: 'Whitefield',
            city: 'Bengaluru',
            lat: 12.9698,
            lng: 77.75,
            languages: ['English', 'Kannada', 'Hindi'],
            specialties: ['Oxygen Concentrator Rental', 'Motorised ICU Home Bed', 'Patient Wheelchair & Walker'],
            basePricePaise: 180000,
            travelFeePaise: 30000,
            commissionRateBps: 1500,
            ratingAvg: 489,
            ratingCount: 64,
            isVerified: true,
            catalogItems: [
              { sku: 'EQP-OXY-5L', name: '5L Oxygen Concentrator (Monthly Rental)', pricePaise: 450000, stock: 9, requiresRx: false },
              { sku: 'EQP-BED-ICU', name: '3-Function Fowler Hospital Bed + Air Mattress (Monthly)', pricePaise: 520000, stock: 6, requiresRx: false },
              { sku: 'EQP-BP-MON', name: 'Omron Clinical BP & SpO2 Kit', pricePaise: 240000, stock: 22, requiresRx: false },
            ],
          },
          {
            providerCode: 'KCM-100001',
            providerType: 'ambulance',
            name: 'RapidCare ALS & Patient Transport Bengaluru',
            registrationNumber: 'KA-01-AMB-4490',
            licenceType: 'Karnataka Transport & ALS Paramedic Permit',
            locality: 'Koramangala',
            city: 'Bengaluru',
            lat: 12.9344,
            lng: 77.619,
            languages: ['Kannada', 'English', 'Hindi'],
            specialties: ['Hospital-to-Home Transfer', 'Oxygen Supported Transport', 'Scheduled Dialysis Pickup'],
            basePricePaise: 180000,
            travelFeePaise: 0,
            commissionRateBps: 1000,
            ratingAvg: 491,
            ratingCount: 130,
            isVerified: true,
          },
        ])
        .onConflictDoNothing()
        .returning();

      const lavikarnshikaAgency = insertedProviders.find((p) => p.providerCode === 'KCA-100001');
      const nammaCareAgency = insertedProviders.find((p) => p.providerCode === 'KCA-100002');

      // 3. Verified Staff Roster (Strict separation: Caretakers vs ANM/GNM/BSc Nurses)
      const insertedStaff = await db
        .insert(staffProfiles)
        .values([
          {
            userId: sysStaffUser?.id ?? null,
            agencyId: lavikarnshikaAgency?.id ?? null,
            staffCode: 'KCS-100001',
            fullName: 'Ananya Deshmukh',
            category: 'bsc_nursing',
            qualification: 'BSc Nursing (Registered Nurse)',
            nursingCouncilRegNo: 'KNC-RN-88412',
            experienceYears: 6,
            skills: ['IV Cannulation', 'Post-Surgery Wound Dressing', 'Vital Monitoring', 'Ryles Tube Care'],
            languages: ['English', 'Kannada', 'Hindi'],
            serviceArea: 'Indiranagar',
            lat: 12.9784,
            lng: 77.6408,
            shift8hPaise: 120000,
            shift10hPaise: 145000,
            shift12hPaise: 170000,
            shift24hPaise: 290000,
            oneTimeVisitPaise: 85000,
            ratingAvg: 494,
            ratingCount: 68,
            availabilityStatus: 'on_duty',
            verificationStatus: 'verified',
            bankVerified: true,
            avatarUrl: '/src/assets/images/avatar_nurse_ananya_1795693516569.jpg',
          },
          {
            agencyId: lavikarnshikaAgency?.id ?? null,
            staffCode: 'KCS-100002',
            fullName: 'Kiran Gowda',
            category: 'trained_caregiver',
            qualification: 'Certified Home Caregiver (Non-Nursing Attendant)',
            nursingCouncilRegNo: '',
            experienceYears: 4,
            skills: ['Mobility Assistance', 'Hygiene & Bed Sponge', 'Meal Support', 'Companionship'],
            languages: ['Kannada', 'English', 'Hindi'],
            serviceArea: 'Koramangala',
            lat: 12.9352,
            lng: 77.6245,
            shift8hPaise: 80000,
            shift10hPaise: 95000,
            shift12hPaise: 110000,
            shift24hPaise: 185000,
            oneTimeVisitPaise: 50000,
            ratingAvg: 486,
            ratingCount: 44,
            availabilityStatus: 'available',
            verificationStatus: 'verified',
            bankVerified: true,
            avatarUrl: '/src/assets/images/avatar_caretaker_kiran_1795693518291.jpg',
          },
          {
            agencyId: lavikarnshikaAgency?.id ?? null,
            staffCode: 'KCS-100003',
            fullName: 'Kavitha Shetty',
            category: 'gnm',
            qualification: 'GNM Diploma Nurse',
            nursingCouncilRegNo: 'KNC-GNM-54210',
            experienceYears: 8,
            skills: ['Tracheostomy Care', 'Catheter Management', 'ICU Step-Down Monitoring', 'Injections'],
            languages: ['Kannada', 'English', 'Tulu'],
            serviceArea: 'Jayanagar',
            lat: 12.9308,
            lng: 77.5838,
            shift8hPaise: 110000,
            shift10hPaise: 135000,
            shift12hPaise: 155000,
            shift24hPaise: 265000,
            oneTimeVisitPaise: 75000,
            ratingAvg: 491,
            ratingCount: 57,
            availabilityStatus: 'available',
            verificationStatus: 'verified',
            bankVerified: true,
          },
          {
            agencyId: nammaCareAgency?.id ?? null,
            staffCode: 'KCS-100004',
            fullName: 'Ramesh Nayak',
            category: 'caretaker',
            qualification: 'Home Caretaker (Personal Care & Mobility)',
            nursingCouncilRegNo: '',
            experienceYears: 5,
            skills: ['Elderly Transfer Support', 'Oral Medication Reminders', 'Walk Assistance'],
            languages: ['Kannada', 'Hindi'],
            serviceArea: 'Whitefield',
            lat: 12.9698,
            lng: 77.75,
            shift8hPaise: 75000,
            shift10hPaise: 90000,
            shift12hPaise: 105000,
            shift24hPaise: 175000,
            oneTimeVisitPaise: 45000,
            ratingAvg: 479,
            ratingCount: 29,
            availabilityStatus: 'available',
            verificationStatus: 'verified',
            bankVerified: true,
          },
          {
            agencyId: nammaCareAgency?.id ?? null,
            staffCode: 'KCS-100005',
            fullName: 'Deepika Nair',
            category: 'anm',
            qualification: 'ANM Auxiliary Nurse Midwife',
            nursingCouncilRegNo: 'KNC-ANM-31904',
            experienceYears: 3,
            skills: ['Vitals Check', 'Blood Sugar Monitoring', 'Basic Dressing', 'Post-Natal Support'],
            languages: ['English', 'Malayalam', 'Kannada'],
            serviceArea: 'HSR Layout',
            lat: 12.9121,
            lng: 77.6446,
            shift8hPaise: 95000,
            shift10hPaise: 115000,
            shift12hPaise: 135000,
            shift24hPaise: 225000,
            oneTimeVisitPaise: 65000,
            ratingAvg: 484,
            ratingCount: 21,
            availabilityStatus: 'available',
            verificationStatus: 'verified',
            bankVerified: true,
          },
        ])
        .onConflictDoNothing()
        .returning();

      // 4. Configurable Services & Multi-Stage Packages
      const insertedServices = await db
        .insert(services)
        .values([
          {
            code: 'SRV-CARE-24H',
            title: '24-Hour Continuous Nursing & Recovery Care',
            category: 'shift_care',
            description: 'Round-the-clock bedside nursing with strict Operations-governed replacement & handover protocol.',
            allowedStaffCategories: ['anm', 'gnm', 'bsc_nursing', 'registered_nurse'],
            durationHours: 24,
            basePricePaise: 265000,
            travelFeePaise: 15000,
            platformFeePaise: 12000,
            gstBps: 0,
            isPackage: false,
          },
          {
            code: 'SRV-CARE-12H',
            title: '12-Hour Day / Night Elderly Care',
            category: 'shift_care',
            description: 'Dedicated daytime or overnight care for seniors, mobility support, and routine monitoring.',
            allowedStaffCategories: ['caretaker', 'trained_caregiver', 'anm', 'gnm', 'bsc_nursing'],
            durationHours: 12,
            basePricePaise: 115000,
            travelFeePaise: 10000,
            platformFeePaise: 8000,
            gstBps: 0,
            isPackage: false,
          },
          {
            code: 'SRV-DOC-VISIT',
            title: 'One-Time Doctor Home Consultation',
            category: 'one_time_visit',
            description: 'KMC-registered physician visit at home for clinical examination, vitals review, and care plan.',
            allowedStaffCategories: ['doctor'],
            durationHours: 1,
            basePricePaise: 150000,
            travelFeePaise: 20000,
            platformFeePaise: 10000,
            gstBps: 0,
            isPackage: false,
          },
          {
            code: 'SRV-NURSE-VISIT',
            title: 'One-Time Nurse Visit (Wound Dressing & Vitals)',
            category: 'one_time_visit',
            description: 'Qualified ANM/GNM/BSc nurse visit for sterile wound dressing, injections, or vitals assessment.',
            allowedStaffCategories: ['anm', 'gnm', 'bsc_nursing', 'registered_nurse'],
            durationHours: 1,
            basePricePaise: 75000,
            travelFeePaise: 12000,
            platformFeePaise: 6000,
            gstBps: 0,
            isPackage: false,
          },
          {
            code: 'PKG-HOSP-HOME',
            title: 'Hospital-to-Home Recovery Coordination Package',
            category: 'hospital_home',
            description: 'End-to-end discharge coordination: Ambulance pickup, specialist review, and 12-hour post-op home nursing.',
            allowedStaffCategories: ['gnm', 'bsc_nursing'],
            durationHours: 12,
            basePricePaise: 480000,
            travelFeePaise: 25000,
            platformFeePaise: 20000,
            gstBps: 0,
            isPackage: true,
            packageComponents: [
              { stage: '01. Patient Pickup & Transport', providerType: 'RapidCare ALS Ambulance (KCM-100001)', scope: 'Oxygen-equipped hospital discharge transfer', pricePaise: 180000 },
              { stage: '02. Discharge Clinical Review', providerType: 'Indiranagar Recovery Hospital (KCH-100001)', scope: 'Physician discharge summary & care protocol', pricePaise: 145000 },
              { stage: '03. Home Nursing Onboarding', providerType: 'Lavikarnshika Home Nursing LLP (KCA-100001)', scope: '12-hour GNM/BSc Nurse bedside setup', pricePaise: 155000 },
            ],
          },
        ])
        .onConflictDoNothing()
        .returning();

      // 5. Version-Controlled Agreements (EN / KN / HI)
      await db
        .insert(agreements)
        .values([
          {
            role: 'customer',
            version: 'v1.1',
            titleEn: 'Karncare Customer & Family Care Service Agreement',
            titleKn: 'ಕಾರ್ನ್‌ಕೇರ್ ಗ್ರಾಹಕ ಮತ್ತು ಕುಟುಂಬ ಸೇವಾ ಒಪ್ಪಂದ',
            titleHi: 'कार्नकेयर ग्राहक और परिवार देखभाल सेवा अनुबंध',
            bodyEn: '1. Karncare is a technology marketplace coordinating independent verified providers and partner agencies including Lavikarnshika Home Nursing Services LLP. 2. Caretakers provide non-medical assistance; medical procedures require ANM/GNM/BSc Nurses or Doctors. 3. For 24-hour duties, handover confirmation is mandatory before Operations closes an assignment. 4. All payments flow through transparent itemised invoices; never pay unreceipted cash to staff.',
            bodyKn: '1. ಕಾರ್ನ್‌ಕೇರ್ ಪರಿಶೀಲಿಸಿದ ಸ್ವತಂತ್ರ ಸೇವಾದಾತರು ಮತ್ತು ಪಾಲುದಾರ ಸಂಸ್ಥೆಗಳನ್ನು ಸಂಪರ್ಕಿಸುವ ತಂತ್ರಜ್ಞಾನ ವೇದಿಕೆಯಾಗಿದೆ. 2. ಕೇರ್‌ಟೇಕರ್‌ಗಳು ವೈದ್ಯಕೀಯೇತರ ಸಹಾಯ ಮಾತ್ರ ನೀಡುತ್ತಾರೆ; ನರ್ಸಿಂಗ್ ಚಿಕಿತ್ಸೆಗೆ ANM/GNM/BSc ನರ್ಸ್ ಅಥವಾ ವೈದ್ಯರು ಅಗತ್ಯ. 3. 24-ಗಂಟೆಗಳ ಕರ್ತವ್ಯದಲ್ಲಿ ಬದಲಿ ಹಸ್ತಾಂತರವನ್ನು ಗ್ರಾಹಕರು ದೃಢೀಕರಿಸಿದ ನಂತರವೇ ಆಪರೇಷನ್ಸ್ ತಂಡವು ಕರ್ತವ್ಯವನ್ನು ಮುಕ್ತಾಯಗೊಳಿಸುತ್ತದೆ.',
            bodyHi: '1. कार्नकेयर सत्यापित स्वतंत्र प्रदाताओं और भागीदार एजेंसियों को जोड़ने वाला एक हेल्थकेयर मार्केटप्लेस है। 2. केयरटेकर केवल गैर-चिकित्सीय सहायता प्रदान करते हैं; नर्सिंग प्रक्रियाओं के लिए योग्य नर्स या डॉक्टर आवश्यक हैं। 3. 24-घंटे की ड्यूटी में हैंडओवर पुष्टि के बाद ही ऑपरेशंस टीम असाइनमेंट बंद करेगी।',
          },
          {
            role: 'staff',
            version: 'v1.1',
            titleEn: 'Karncare Staff Duty Code, Attendance & 24-Hour Handover Agreement',
            titleKn: 'ಕಾರ್ನ್‌ಕೇರ್ ಸಿಬ್ಬಂದಿ ಕರ್ತವ್ಯ, ಹಾಜರಾತಿ ಮತ್ತು 24-ಗಂಟೆ ಹಸ್ತಾಂತರ ಒಪ್ಪಂದ',
            titleHi: 'कार्नकेयर स्टाफ ड्यूटी नियम, उपस्थिति और 24-घंटे हैंडओवर अनुबंध',
            bodyEn: '1. Report on time and verify attendance via both Customer OTP and GPS check-in. 2. Never falsify GPS, share patient data, or collect unauthorised money. 3. 24-HOUR DUTY RULE: You must never abandon a patient without safe handover (except immediate personal danger via Emergency SOS / Safe Exit). Only Karncare Operations closes 24-hour duties after replacement handover. 4. Serious violations undergo due-process investigation before any lawful action.',
            bodyKn: '1. ಸಮಯಕ್ಕೆ ಸರಿಯಾಗಿ ಹಾಜರಾಗಿ ಮತ್ತು ಗ್ರಾಹಕರ OTP ಹಾಗೂ GPS ಮೂಲಕ ಹಾಜರಾತಿ ದೃಢೀಕರಿಸಿ. 2. ರೋಗಿಯ ಗೌಪ್ಯತೆ ಕಾಪಾಡಿ ಮತ್ತು ಅನಧಿಕೃತ ಹಣ ಪಡೆಯಬೇಡಿ. 3. 24-ಗಂಟೆಗಳ ಕರ್ತವ್ಯ: ಸುರಕ್ಷಿತ ಹಸ್ತಾಂತರವಿಲ್ಲದೆ ರೋಗಿಯನ್ನು ಬಿಟ್ಟು ಹೋಗಬಾರದು (ತುರ್ತು SOS ಸುರಕ್ಷತಾ ಅಪಾಯ ಹೊರತುಪಡಿಸಿ). ಕಂಪನಿ ಆಪರೇಷನ್ಸ್ ಮಾತ್ರ 24-ಗಂಟೆಗಳ ಕರ್ತವ್ಯವನ್ನು ಮುಕ್ತಾಯಗೊಳಿಸುತ್ತದೆ.',
            bodyHi: '1. समय पर रिपोर्ट करें और ग्राहक OTP तथा GPS चेक-इन दोनों से उपस्थिति सत्यापित करें। 2. रोगी की गोपनीयता बनाए रखें और अनधिकृत धन न लें। 3. 24-घंटे ड्यूटी नियम: सुरक्षित हैंडओवर के बिना रोगी को न छोड़ें (तत्काल सुरक्षा खतरे को छोड़कर)। केवल ऑपरेशंस टीम ही 24-घंटे ड्यूटी बंद करेगी।',
          },
          {
            role: 'provider',
            version: 'v1.1',
            titleEn: 'Karncare Partner Agency, Doctor, Hospital & Vendor Marketplace Agreement',
            titleKn: 'ಕಾರ್ನ್‌ಕೇರ್ ಪಾಲುದಾರ ಸಂಸ್ಥೆ, ವೈದ್ಯರು ಮತ್ತು ಮಾರಾಟಗಾರರ ಒಪ್ಪಂದ',
            titleHi: 'कार्नकेयर पार्टनर एजेंसी, डॉक्टर, अस्पताल और विक्रेता अनुबंध',
            bodyEn: '1. Maintain valid KPME, KMC, KNC, or Form 20/21 drug licences at all times. 2. Medical decisions rest solely with registered clinicians. 3. Transparent commission and GST terms apply per commercial schedule; no double charging or prohibited doctor referral commissions.',
            bodyKn: '1. ಮಾನ್ಯ KPME, KMC, KNC ಅಥವಾ ಔಷಧ ಪರವಾನಗಿಗಳನ್ನು ಸದಾ ನವೀಕರಿಸಿರಬೇಕು. 2. ವೈದ್ಯಕೀಯ ನಿರ್ಧಾರಗಳು ನೋಂದಾಯಿತ ವೈದ್ಯರಿಗೆ ಮಾತ್ರ ಸೀಮಿತವಾಗಿವೆ. 3. ಪಾರದರ್ಶಕ ಕಮಿಷನ್ ಮತ್ತು GST ನಿಯಮಗಳು ಅನ್ವಯಿಸುತ್ತವೆ.',
            bodyHi: '1. वैध KPME, KMC, KNC या ड्रग लाइसेंस हमेशा बनाए रखें। 2. चिकित्सीय निर्णय केवल पंजीकृत चिकित्सकों के पास रहेंगे। 3. पारदर्शी कमीशन और GST शर्तें लागू होंगी।',
          },
        ])
        .onConflictDoNothing();

      // 6. Seed Sample Patient, Active 24-Hour Duty Booking, Invoice & 8-Ledger Entries
      if (sysCustomer && insertedStaff[0] && insertedServices[0]) {
        const [patient] = await db
          .insert(patientProfiles)
          .values({
            customerUserId: sysCustomer.id,
            patientName: 'Narayana Murthy (78 yrs)',
            age: 78,
            gender: 'Male',
            mobilityStatus: 'post_surgery_recovery',
            medicalNotes: 'Post hip-replacement recovery. Requires BP monitoring q6h, sterile dressing check, and assisted mobility.',
            locality: 'Indiranagar',
            city: 'Bengaluru',
            address: '42, 12th Main Road, HAL 2nd Stage, Indiranagar, Bengaluru 560008',
            lat: 12.9784,
            lng: 77.6408,
            emergencyContactName: 'Suresh Murthy',
            emergencyContactPhone: '+91-98450-33210',
          })
          .returning();

        const [booking24h] = await db
          .insert(bookings)
          .values({
            bookingCode: 'KCB-2026-1001',
            customerUserId: sysCustomer.id,
            patientId: patient.id,
            serviceId: insertedServices[0].id,
            providerId: lavikarnshikaAgency?.id ?? null,
            assignedStaffId: insertedStaff[0].id,
            bookingType: 'shift_care',
            shiftDurationHours: 24,
            is24HourDuty: true,
            scheduledStart: new Date(Date.now() - 4 * 3600 * 1000),
            locality: 'Indiranagar',
            address: '42, 12th Main Road, HAL 2nd Stage, Indiranagar, Bengaluru 560008',
            lat: 12.9784,
            lng: 77.6408,
            careInstructions: 'Check BP every 6 hours, assist evening physiotherapy walk, ensure evening antibiotics after dinner.',
            status: 'active_duty',
            serviceFeePaise: 290000,
            travelFeePaise: 15000,
            platformFeePaise: 12000,
            discountPaise: 0,
            gstPaise: 0,
            totalPaise: 317000,
            paymentStatus: 'paid',
            customerOtp: '482910',
          })
          .returning();

        const [duty24h] = await db
          .insert(dutySessions)
          .values({
            bookingId: booking24h.id,
            staffId: insertedStaff[0].id,
            is24HourDuty: true,
            status: 'active',
            startOtpVerified: true,
            startLat: 12.9785,
            startLng: 77.6409,
            geofenceVerified: true,
            trackingActive: true,
          })
          .returning();

        await db.insert(invoices).values({
          invoiceNumber: 'INV-KRN-2026-1001',
          bookingId: booking24h.id,
          issuerName: 'Lavikarnshika Home Nursing Services LLP via Karncare',
          issuerGstin: '29AAKCK4829L1Z5',
          serviceFeePaise: 290000,
          travelFeePaise: 15000,
          platformFeePaise: 12000,
          discountPaise: 0,
          gstPaise: 0,
          totalPaise: 317000,
          paymentStatus: 'paid',
        });

        await db.insert(ledgerEntries).values([
          {
            ledgerType: 'customer_payment',
            bookingId: booking24h.id,
            accountId: 'KCU-100001',
            direction: 'debit',
            amountPaise: 317000,
            description: 'Payment settled for 24h BSc Nursing Duty KCB-2026-1001',
          },
          {
            ledgerType: 'customer_service_credit',
            accountId: 'KCU-100001',
            direction: 'credit',
            amountPaise: 50000,
            description: 'Prepaid family care service credit balance',
          },
          {
            ledgerType: 'staff_earnings',
            bookingId: booking24h.id,
            accountId: 'KCS-100001',
            direction: 'credit',
            amountPaise: 255200,
            description: 'Net 24h duty shift earnings (88% of service fee)',
          },
          {
            ledgerType: 'provider_settlement',
            bookingId: booking24h.id,
            accountId: 'KCA-100001',
            direction: 'credit',
            amountPaise: 34800,
            description: 'Partner agency coordination share for Lavikarnshika LLP',
          },
          {
            ledgerType: 'vendor_commission',
            accountId: 'KCV-100002',
            direction: 'credit',
            amountPaise: 67500,
            description: 'Monthly 15% commission on Oxygen Concentrator rental',
            makerCheckerStatus: 'pending_checker',
          },
          {
            ledgerType: 'platform_revenue',
            bookingId: booking24h.id,
            accountId: 'PLATFORM',
            direction: 'credit',
            amountPaise: 12000,
            description: 'Karncare platform facilitation fee KCB-2026-1001',
          },
          {
            ledgerType: 'referral_reward',
            accountId: 'KCU-100001',
            direction: 'credit',
            amountPaise: 25000,
            description: 'Customer referral reward upon completed qualifying booking',
          },
        ]);

        await db.insert(referralEvents).values([
          {
            referrerUserId: sysCustomer.id,
            refereeName: 'Meera Krishnan',
            refereeRole: 'customer',
            referralType: 'customer_to_customer',
            status: 'reward_approved',
            rewardPaise: 25000,
          },
          {
            referrerUserId: sysStaffUser?.id ?? sysCustomer.id,
            refereeName: 'Kavitha Shetty (GNM)',
            refereeRole: 'staff',
            referralType: 'staff_to_staff',
            status: 'verified',
            rewardPaise: 50000,
          },
          {
            referrerUserId: sysCustomer.id,
            refereeName: 'Duplicate Mobile Check #881',
            refereeRole: 'customer',
            referralType: 'customer_to_customer',
            status: 'rejected',
            rejectionReason: 'Anti-fraud rule: Duplicate device & same household mobile detected',
            rewardPaise: 0,
          },
        ]);

        await db.insert(complaints).values({
          complaintCode: 'CMP-2026-0041',
          bookingId: booking24h.id,
          reporterUserId: sysCustomer.id,
          accusedStaffId: insertedStaff[1]?.id ?? insertedStaff[0].id,
          category: 'Punctuality & Shift Arrival Delay',
          severity: 'standard',
          description: 'Morning arrival delayed by 35 minutes due to Outer Ring Road traffic without prior notification.',
          workflowStep: 'staff_response',
          staffResponse: 'Traffic diversion at Silk Board; notified Control Room 15 mins prior.',
          decisionAction: 'pending',
        });

        await db.insert(replacementRequests).values({
          ticketCode: 'REP-2026-0018',
          bookingId: booking24h.id,
          dutySessionId: duty24h.id,
          requestedByUserId: sysStaffUser?.id ?? sysCustomer.id,
          requestedByRole: 'staff',
          reason: 'Scheduled 24-hour shift rotation after completion of 24h cycle; requesting qualified GNM/BSc relief.',
          proposedStaffId: insertedStaff[2]?.id ?? null,
          customerApproved: false,
          replacementStaffAccepted: false,
          handoverCompleted: false,
          status: 'staff_proposed',
        });

        await db.insert(auditLogs).values({
          actorUserId: sysOps?.id ?? null,
          actorKarncareId: 'KCO-100001',
          action: 'MARKETPLACE_INITIALIZED',
          entityType: 'system',
          entityId: 'KARNCARE-BLR',
          details: { region: 'asia-south1', city: 'Bengaluru', initialPartner: 'Lavikarnshika Home Nursing Services LLP' },
        });
      }
      }

      // Ensure completed service bookings & tax invoices exist for CustomerFamilyView PDF invoice generation
      const [existingCompleted] = await db
        .select({ id: bookings.id })
        .from(bookings)
        .where(eq(bookings.bookingCode, 'KCB-2026-0994'))
        .limit(1);

      if (!existingCompleted) {
        const [customerRow] = await db.select().from(users).where(eq(users.karncareId, 'KCU-100001')).limit(1);
        const [fallbackUser] = customerRow ? [customerRow] : await db.select().from(users).limit(1);
        const [patientRow] = await db.select().from(patientProfiles).limit(1);
        const staffRows = await db.select().from(staffProfiles).limit(3);
        const providerRows = await db.select().from(providers);
        const serviceRows = await db.select().from(services);

        if (fallbackUser) {
          const agencyProv = providerRows.find((p) => p.providerType === 'agency') ?? providerRows[0];
          const equipProv = providerRows.find((p) => p.providerType === 'equipment_vendor') ?? providerRows[0];
          const shift12Srv = serviceRows.find((s) => s.code === 'SRV-NURSE-12H') ?? serviceRows[0];
          const nurseStaff = staffRows[1] ?? staffRows[0];

          const [completedNursingBooking] = await db
            .insert(bookings)
            .values({
              bookingCode: 'KCB-2026-0994',
              customerUserId: fallbackUser.id,
              patientId: patientRow?.id ?? null,
              serviceId: shift12Srv?.id ?? null,
              providerId: agencyProv?.id ?? null,
              assignedStaffId: nurseStaff?.id ?? null,
              bookingType: 'shift_care',
              shiftDurationHours: 12,
              is24HourDuty: false,
              scheduledStart: new Date(Date.now() - 48 * 3600 * 1000),
              locality: 'Indiranagar',
              address: '42, 12th Main Road, HAL 2nd Stage, Indiranagar, Bengaluru 560008',
              lat: 12.9784,
              lng: 77.6408,
              careInstructions: '12-hour post-operative IV drip monitoring, surgical dressing & vitals charting.',
              status: 'completed',
              serviceFeePaise: 125000,
              travelFeePaise: 15000,
              platformFeePaise: 10000,
              discountPaise: 0,
              gstPaise: 1800,
              totalPaise: 151800,
              paymentStatus: 'paid',
              customerOtp: '719204',
            })
            .returning();

          if (nurseStaff) {
            await db.insert(dutySessions).values({
              bookingId: completedNursingBooking.id,
              staffId: nurseStaff.id,
              is24HourDuty: false,
              status: 'completed',
              startOtpVerified: true,
              startLat: 12.9784,
              startLng: 77.6408,
              geofenceVerified: true,
              trackingActive: false,
              endedAt: new Date(Date.now() - 36 * 3600 * 1000),
            });
          }

          await db.insert(invoices).values({
            invoiceNumber: 'INV-KRN-2026-0994',
            bookingId: completedNursingBooking.id,
            issuerName: 'Lavikarnshika Home Nursing Services LLP via Karncare',
            issuerGstin: '29AAKCK4829L1Z5',
            serviceFeePaise: 125000,
            travelFeePaise: 15000,
            platformFeePaise: 10000,
            discountPaise: 0,
            gstPaise: 1800,
            totalPaise: 151800,
            paymentStatus: 'paid',
            issuedAt: new Date(Date.now() - 36 * 3600 * 1000),
          });

          const [completedEquipBooking] = await db
            .insert(bookings)
            .values({
              bookingCode: 'KCB-2026-0988',
              customerUserId: fallbackUser.id,
              patientId: patientRow?.id ?? null,
              providerId: equipProv?.id ?? null,
              bookingType: 'equipment_rental',
              is24HourDuty: false,
              scheduledStart: new Date(Date.now() - 96 * 3600 * 1000),
              locality: 'Koramangala',
              address: '42, 12th Main Road, HAL 2nd Stage, Indiranagar, Bengaluru 560008',
              lat: 12.9352,
              lng: 77.6245,
              careInstructions: '5L Oxygen Concentrator monthly setup, pulse oximeter calibration & home delivery.',
              status: 'completed',
              serviceFeePaise: 300000,
              travelFeePaise: 15000,
              platformFeePaise: 10000,
              discountPaise: 25000,
              gstPaise: 37800,
              totalPaise: 337800,
              paymentStatus: 'paid',
              customerOtp: '335812',
            })
            .returning();

          await db.insert(invoices).values({
            invoiceNumber: 'INV-KRN-2026-0988',
            bookingId: completedEquipBooking.id,
            issuerName: `${equipProv?.name || 'MedEquip Bengaluru Rentals'} via Karncare`,
            issuerGstin: '29AAKCK4829L1Z5',
            serviceFeePaise: 300000,
            travelFeePaise: 15000,
            platformFeePaise: 10000,
            discountPaise: 25000,
            gstPaise: 37800,
            totalPaise: 337800,
            paymentStatus: 'paid',
            issuedAt: new Date(Date.now() - 72 * 3600 * 1000),
          });
        }
      }

      // Ensure referral_rewards is populated for the seeded approved referral event
      const existingRewards = await db.select({ id: referralRewards.id }).from(referralRewards).limit(1);
      if (existingRewards.length === 0) {
        const [approvedEv] = await db
          .select()
          .from(referralEvents)
          .where(eq(referralEvents.status, 'reward_approved'))
          .limit(1);
        const [completedBooking] = await db
          .select()
          .from(bookings)
          .where(eq(bookings.status, 'completed'))
          .limit(1);

        if (approvedEv && completedBooking) {
          await db
            .update(referralEvents)
            .set({
              referralCode: 'KRN-SURESH01',
              qualifyingBookingId: completedBooking.id,
              updatedAt: new Date(),
            })
            .where(eq(referralEvents.id, approvedEv.id));

          await db
            .insert(referralRewards)
            .values({
              referralEventId: approvedEv.id,
              referrerUserId: approvedEv.referrerUserId,
              bookingId: completedBooking.id,
              rewardCode: 'RWD-2026-1001',
              referralType: approvedEv.referralType,
              grossRewardPaise: approvedEv.rewardPaise || 25000,
              currency: 'INR',
              eligibilityReason: 'Qualifying completed booking verified (customer_to_customer).',
              status: 'credited',
              creditedAt: new Date(Date.now() - 36 * 3600 * 1000),
            })
            .onConflictDoNothing();
        }
      }

      // Ensure initial staff shift slot & day-off requests exist for calendar & admin approval workflow
      const existingShiftReqs = await db
        .select({ id: staffShiftRequests.id })
        .from(staffShiftRequests)
        .limit(1);
      if (existingShiftReqs.length === 0) {
        const staffRows = await db.select().from(staffProfiles).limit(3);
        const [fallbackRequester] = await db.select().from(users).limit(1);
        const targetKiran = staffRows.find((s) => s.staffCode === 'KCS-100002') ?? staffRows[0];
        const targetKavitha = staffRows.find((s) => s.staffCode === 'KCS-100003') ?? staffRows[0];

        if (targetKiran && fallbackRequester) {
          const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
          const inThreeDays = new Date(Date.now() + 72 * 3600 * 1000).toISOString().slice(0, 10);

          await db
            .insert(staffShiftRequests)
            .values([
              {
                requestCode: 'SHF-2026-1001',
                staffId: targetKiran.id,
                requestedByUserId: fallbackRequester.id,
                requestType: 'shift_slot',
                requestDate: tomorrow,
                shiftSlot: 'day_12h',
                startTime: '08:00',
                endTime: '20:00',
                reason: 'Available for Koramangala geriatric 12-hour daytime rotation.',
                status: 'pending_approval',
              },
              {
                requestCode: 'SHF-2026-1002',
                staffId: (targetKavitha || targetKiran).id,
                requestedByUserId: fallbackRequester.id,
                requestType: 'day_off',
                requestDate: inThreeDays,
                shiftSlot: 'full_day_off',
                startTime: '00:00',
                endTime: '23:59',
                reason: 'Scheduled family medical checkup in Jayanagar.',
                status: 'approved',
                reviewNotes: 'Approved by Control Room; relief standby assigned.',
                reviewedAt: new Date(),
              },
            ])
            .onConflictDoNothing();
        }
      }

      // Ensure secondary ALS ambulance station exists across Bengaluru
      await db
        .insert(providers)
        .values([
          {
            providerCode: 'KCM-100002',
            providerType: 'ambulance',
            name: 'LifeLine Cardiac & ICU Ambulance East Bengaluru',
            registrationNumber: 'KA-03-AMB-7721',
            licenceType: 'Karnataka Critical Care ALS Ambulance Permit',
            locality: 'Indiranagar',
            city: 'Bengaluru',
            lat: 12.9766,
            lng: 77.6382,
            languages: ['English', 'Kannada', 'Hindi'],
            specialties: ['Cardiac ALS Dispatch', 'Ventilator Ambulance', '108 Rapid Coordination'],
            basePricePaise: 210000,
            travelFeePaise: 0,
            commissionRateBps: 1000,
            ratingAvg: 493,
            ratingCount: 96,
            isVerified: true,
          },
        ])
        .onConflictDoNothing();

      // Ensure an upcoming confirmed healthcare visit exists within the 2-hour pre-visit alert window
      const [existingUpcoming] = await db
        .select()
        .from(bookings)
        .where(eq(bookings.bookingCode, 'KCB-2026-1015'))
        .limit(1);

      const upcomingTargetDate = new Date(Date.now() + 95 * 60 * 1000);
      if (!existingUpcoming) {
        const [customerRow] = await db.select().from(users).where(eq(users.karncareId, 'KCU-100001')).limit(1);
        const [fallbackUser] = customerRow ? [customerRow] : await db.select().from(users).limit(1);
        const [patientRow] = await db.select().from(patientProfiles).limit(1);
        const [nurseKavitha] = await db
          .select()
          .from(staffProfiles)
          .where(eq(staffProfiles.staffCode, 'KCS-100003'))
          .limit(1);
        const [visitSrv] = await db
          .select()
          .from(services)
          .where(eq(services.code, 'SRV-NURSE-VISIT'))
          .limit(1);

        if (fallbackUser) {
          await db
            .insert(bookings)
            .values({
              bookingCode: 'KCB-2026-1015',
              customerUserId: fallbackUser.id,
              patientId: patientRow?.id ?? null,
              serviceId: visitSrv?.id ?? null,
              assignedStaffId: nurseKavitha?.id ?? null,
              bookingType: 'one_time_visit',
              is24HourDuty: false,
              scheduledStart: upcomingTargetDate,
              locality: 'Jayanagar',
              address: '42, 12th Main Road, HAL 2nd Stage, Indiranagar, Bengaluru 560008',
              lat: 12.9784,
              lng: 77.6408,
              careInstructions: 'Scheduled post-operative sterile wound dressing & vitals check.',
              status: 'confirmed',
              serviceFeePaise: 75000,
              travelFeePaise: 10000,
              platformFeePaise: 6000,
              discountPaise: 0,
              gstPaise: 0,
              totalPaise: 91000,
              paymentStatus: 'paid',
              customerOtp: '642819',
            })
            .onConflictDoNothing();
        }
      } else if (
        existingUpcoming.status === 'confirmed' &&
        new Date(existingUpcoming.scheduledStart).getTime() <= Date.now()
      ) {
        await db
          .update(bookings)
          .set({ scheduledStart: upcomingTargetDate })
          .where(eq(bookings.id, existingUpcoming.id));
      }

      // Ensure at least one verified post-completion review exists for completed booking history
      const existingReviews = await db.select({ id: reviews.id }).from(reviews).limit(1);
      if (existingReviews.length === 0) {
        const [completedEquip] = await db
          .select()
          .from(bookings)
          .where(eq(bookings.bookingCode, 'KCB-2026-0988'))
          .limit(1);
        if (completedEquip) {
          await db.insert(reviews).values({
            bookingId: completedEquip.id,
            authorUserId: completedEquip.customerUserId,
            staffId: completedEquip.assignedStaffId,
            providerId: completedEquip.providerId,
            serviceId: completedEquip.serviceId,
            rating: 5,
            staffRating: null,
            serviceRating: 5,
            punctualityRating: 5,
            reviewTags: ['Punctual Arrival', 'Smooth Equipment Setup', 'Clear Communication'],
            comment:
              'Oxygen concentrator arrived within 2 hours, technician calibrated SpO2 meter and demonstrated flow settings clearly.',
            isVerifiedCompleted: true,
          });
        }
      }

      seededDone = true;
    } catch (err) {
      seedPromise = null;
      console.error('Seed initialization failed:', err);
      throw new Error('Failed to initialize marketplace catalog.', { cause: err });
    }
  })();

  return seedPromise;
}
