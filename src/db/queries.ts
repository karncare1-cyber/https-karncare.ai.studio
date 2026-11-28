import { desc, eq, inArray, or } from 'drizzle-orm';
import { db } from './index.ts';
import { ensureUserReferralCode, generateUniqueReferralCode } from '../services/referral-engine.ts';
import { maskMobileNumber } from '../utils/phone-mask.ts';
import {
  agreementAcceptances,
  agreements,
  auditLogs,
  bookings,
  careCoordinatorMessages,
  complaints,
  dutySessions,
  emergencyAlerts,
  emergencyDispatches,
  familyAccess,
  incidentReports,
  insuranceClaims,
  insurancePolicies,
  invoices,
  ledgerEntries,
  locationEvents,
  medicalRecords,
  medicationReminders,
  patientProfiles,
  providers,
  referralEvents,
  referralRewards,
  replacementRequests,
  reviews,
  services,
  staffDocuments,
  staffProfiles,
  staffShiftRequests,
  users,
} from './schema.ts';

function generateKarncareId(role: string): string {
  const prefixMap: Record<string, string> = {
    customer: 'KCU',
    family_member: 'KCF',
    staff: 'KCS',
    doctor: 'KCD',
    agency: 'KCA',
    hospital: 'KCH',
    clinic: 'KCL',
    pharmacy: 'KCP',
    vendor: 'KCV',
    ambulance: 'KCM',
    operations: 'KCO',
    super_admin: 'KCA-ADM',
  };
  const prefix = prefixMap[role] || 'KCU';
  const rand = Math.floor(100000 + Math.random() * 899999);
  return `${prefix}-${rand}`;
}

export async function getOrCreateUser(uid: string, email: string, fullName?: string) {
  try {
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing[0]) {
      if (!existing[0].referralCode || !existing[0].referralCode.trim()) {
        const referralCode = await ensureUserReferralCode(existing[0].id);
        return { ...existing[0], referralCode };
      }
      return existing[0];
    }

    const karncareId = generateKarncareId('customer');
    const referralCode = await generateUniqueReferralCode();

    const inserted = await db
      .insert(users)
      .values({
        uid,
        karncareId,
        fullName: fullName || email.split('@')[0] || 'Karncare Member',
        email,
        role: 'customer',
        referralCode,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, updatedAt: new Date() },
      })
      .returning();

    return inserted[0];
  } catch (error) {
    console.error('Database query failed (getOrCreateUser):', error);
    throw new Error('Failed to load user account.', { cause: error });
  }
}

export async function getMarketplaceCatalog() {
  try {
    const [allProviders, allStaff, allServices, allAgreements] = await Promise.all([
      db.select().from(providers).orderBy(desc(providers.ratingAvg)),
      db.select().from(staffProfiles).orderBy(desc(staffProfiles.ratingAvg)),
      db.select().from(services),
      db.select().from(agreements),
    ]);
    return { providers: allProviders, staff: allStaff, services: allServices, agreements: allAgreements };
  } catch (error) {
    console.error('Database query failed (getMarketplaceCatalog):', error);
    throw new Error('Failed to load marketplace listings.', { cause: error });
  }
}

export async function getWorkspaceOverview(userId?: string, userRole = 'customer') {
  try {
    const canViewStaffDocs = ['staff', 'operations', 'super_admin'].includes(userRole);
    const isOpsOrAdmin = ['operations', 'super_admin'].includes(userRole);
    const familyPatientRows = userId && !isOpsOrAdmin
      ? await db
          .select({ patientId: familyAccess.patientId })
          .from(familyAccess)
          .where(eq(familyAccess.ownerUserId, userId))
      : [];
    const familyPatientIds = familyPatientRows.map((r) => r.patientId);

    const medicalRecordsProjection = {
      id: medicalRecords.id,
      recordCode: medicalRecords.recordCode,
      customerUserId: medicalRecords.customerUserId,
      patientId: medicalRecords.patientId,
      bookingId: medicalRecords.bookingId,
      recordType: medicalRecords.recordType,
      title: medicalRecords.title,
      issuerName: medicalRecords.issuerName,
      recordDate: medicalRecords.recordDate,
      clinicalNotes: medicalRecords.clinicalNotes,
      originalFileName: medicalRecords.originalFileName,
      mimeType: medicalRecords.mimeType,
      fileSizeBytes: medicalRecords.fileSizeBytes,
      storageBackend: medicalRecords.storageBackend,
      sha256Checksum: medicalRecords.sha256Checksum,
      createdAt: medicalRecords.createdAt,
    };

    const [
      allUsers,
      allPatients,
      allFamily,
      allBookings,
      allDuties,
      allReplacements,
      allAlerts,
      allDispatches,
      allInvoices,
      allLedgers,
      allReferrals,
      allReferralRewards,
      allComplaints,
      allAudits,
      allAcceptances,
      allReviews,
      allStaffDocs,
      allIncidentReports,
      allShiftRequests,
      allInsurancePolicies,
      allInsuranceClaims,
      allMedicalRecords,
      allMedicationReminders,
      allCoordinatorMessages,
    ] = await Promise.all([
      db.select().from(users).orderBy(desc(users.createdAt)),
      db.select().from(patientProfiles).orderBy(desc(patientProfiles.createdAt)),
      db.select().from(familyAccess),
      db.select().from(bookings).orderBy(desc(bookings.createdAt)),
      db.select().from(dutySessions).orderBy(desc(dutySessions.startedAt)),
      db.select().from(replacementRequests).orderBy(desc(replacementRequests.createdAt)),
      db.select().from(emergencyAlerts).orderBy(desc(emergencyAlerts.createdAt)),
      isOpsOrAdmin
        ? db.select().from(emergencyDispatches).orderBy(desc(emergencyDispatches.createdAt))
        : userId
          ? db
              .select()
              .from(emergencyDispatches)
              .where(eq(emergencyDispatches.triggeredByUserId, userId))
              .orderBy(desc(emergencyDispatches.createdAt))
          : Promise.resolve([]),
      db.select().from(invoices).orderBy(desc(invoices.issuedAt)),
      db.select().from(ledgerEntries).orderBy(desc(ledgerEntries.createdAt)),
      db.select().from(referralEvents).orderBy(desc(referralEvents.createdAt)),
      db.select().from(referralRewards).orderBy(desc(referralRewards.createdAt)),
      db.select().from(complaints).orderBy(desc(complaints.createdAt)),
      db.select().from(auditLogs).orderBy(desc(auditLogs.createdAt)).limit(50),
      userId ? db.select().from(agreementAcceptances).where(eq(agreementAcceptances.userId, userId)) : Promise.resolve([]),
      db.select().from(reviews).orderBy(desc(reviews.createdAt)),
      canViewStaffDocs
        ? db.select().from(staffDocuments).orderBy(desc(staffDocuments.createdAt))
        : Promise.resolve([]),
      canViewStaffDocs
        ? db.select().from(incidentReports).orderBy(desc(incidentReports.createdAt))
        : Promise.resolve([]),
      canViewStaffDocs
        ? db.select().from(staffShiftRequests).orderBy(desc(staffShiftRequests.createdAt))
        : Promise.resolve([]),
      isOpsOrAdmin
        ? db.select().from(insurancePolicies).orderBy(desc(insurancePolicies.createdAt))
        : userId
          ? db
              .select()
              .from(insurancePolicies)
              .where(eq(insurancePolicies.customerUserId, userId))
              .orderBy(desc(insurancePolicies.createdAt))
          : Promise.resolve([]),
      isOpsOrAdmin
        ? db.select().from(insuranceClaims).orderBy(desc(insuranceClaims.submittedAt))
        : userId
          ? db
              .select()
              .from(insuranceClaims)
              .where(eq(insuranceClaims.customerUserId, userId))
              .orderBy(desc(insuranceClaims.submittedAt))
          : Promise.resolve([]),
      isOpsOrAdmin
        ? db
            .select(medicalRecordsProjection)
            .from(medicalRecords)
            .orderBy(desc(medicalRecords.recordDate), desc(medicalRecords.createdAt))
        : userId
          ? db
              .select(medicalRecordsProjection)
              .from(medicalRecords)
              .where(
                familyPatientIds.length > 0
                  ? or(
                      eq(medicalRecords.customerUserId, userId),
                      inArray(medicalRecords.patientId, familyPatientIds)
                    )
                  : eq(medicalRecords.customerUserId, userId)
              )
              .orderBy(desc(medicalRecords.recordDate), desc(medicalRecords.createdAt))
          : Promise.resolve([]),
      isOpsOrAdmin
        ? db.select().from(medicationReminders).orderBy(desc(medicationReminders.createdAt))
        : userId
          ? db
              .select()
              .from(medicationReminders)
              .where(
                familyPatientIds.length > 0
                  ? or(
                      eq(medicationReminders.customerUserId, userId),
                      inArray(medicationReminders.patientId, familyPatientIds)
                    )
                  : eq(medicationReminders.customerUserId, userId)
              )
              .orderBy(desc(medicationReminders.createdAt))
          : Promise.resolve([]),
      isOpsOrAdmin
        ? db.select().from(careCoordinatorMessages).orderBy(careCoordinatorMessages.createdAt).limit(150)
        : userId
          ? db
              .select()
              .from(careCoordinatorMessages)
              .where(eq(careCoordinatorMessages.customerUserId, userId))
              .orderBy(careCoordinatorMessages.createdAt)
              .limit(100)
          : Promise.resolve([]),
    ]);

    const maskedUsers = allUsers.map((u) => ({
      ...u,
      mobile: maskMobileNumber(u.mobile),
    }));
    const maskedPatients = allPatients.map((p) => ({
      ...p,
      emergencyContactPhone: maskMobileNumber(p.emergencyContactPhone),
    }));
    const maskedFamily = allFamily.map((f) => ({
      ...f,
      familyMemberMobile: maskMobileNumber(f.familyMemberMobile),
    }));
    const maskedDispatches = allDispatches.map((d) => ({
      ...d,
      callerPhone: d.callerPhone ? maskMobileNumber(d.callerPhone) : d.callerPhone,
    }));
    const maskedReferrals = allReferrals.map((r) => ({
      ...r,
      refereeMobile: r.refereeMobile ? maskMobileNumber(r.refereeMobile) : r.refereeMobile,
    }));

    return {
      users: maskedUsers,
      patients: maskedPatients,
      familyAccess: maskedFamily,
      bookings: allBookings,
      dutySessions: allDuties,
      replacementRequests: allReplacements,
      emergencyAlerts: allAlerts,
      emergencyDispatches: maskedDispatches,
      invoices: allInvoices,
      ledgerEntries: allLedgers,
      referralEvents: maskedReferrals,
      referralRewards: allReferralRewards,
      complaints: allComplaints,
      auditLogs: allAudits,
      agreementAcceptances: allAcceptances,
      reviews: allReviews,
      staffDocuments: allStaffDocs,
      incidentReports: allIncidentReports,
      staffShiftRequests: allShiftRequests,
      insurancePolicies: allInsurancePolicies,
      insuranceClaims: allInsuranceClaims,
      medicalRecords: allMedicalRecords,
      medicationReminders: allMedicationReminders,
      careCoordinatorMessages: allCoordinatorMessages,
    };
  } catch (error) {
    console.error('Database query failed (getWorkspaceOverview):', error);
    throw new Error('Failed to load operational workspace data.', { cause: error });
  }
}

export async function recordAuditLog(params: {
  actorUserId?: string | null;
  actorKarncareId: string;
  action: string;
  entityType: string;
  entityId: string;
  details?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId ?? null,
      actorKarncareId: params.actorKarncareId,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      details: params.details ?? {},
    });
  } catch (error) {
    console.error('Failed to write audit log:', error);
  }
}

export async function createLocationPing(params: {
  dutySessionId: string;
  staffId: string;
  lat: number;
  lng: number;
  distanceFromSiteMeters: number;
  suspiciousFlag: boolean;
}) {
  try {
    const [row] = await db.insert(locationEvents).values(params).returning();
    return row;
  } catch (error) {
    console.error('Database query failed (createLocationPing):', error);
    throw new Error('Failed to log duty location event.', { cause: error });
  }
}
