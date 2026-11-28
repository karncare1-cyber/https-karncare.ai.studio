import 'dotenv/config';
import express from 'express';
import path from 'path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'url';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket } from 'ws';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { db, getPoolMetrics, shutdownPool, withTransaction } from './src/db/index.ts';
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
  medicalRecords,
  medicationReminders,
  notifications,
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
} from './src/db/schema.ts';
import { ensureSeeded } from './src/db/seed.ts';
import {
  createLocationPing,
  getMarketplaceCatalog,
  getOrCreateUser,
  getWorkspaceOverview,
  recordAuditLog,
} from './src/db/queries.ts';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { auditAdminRequest } from './src/middleware/audit-logger.ts';
import {
  deleteStaffDocumentFromStorage,
  downloadStaffDocumentBuffer,
  evaluateStaffDocumentCompliance,
  uploadStaffDocumentToStorage,
} from './src/services/staff-document-storage.ts';
import {
  buildChronologicalHistoryEncryptedPdf,
  buildEncryptedMedicalRecordPdf,
  ensureStarterMedicalRecordsForUser,
  retrieveMedicalRecordAttachment,
  storeMedicalRecordFile,
} from './src/services/medical-records-vault.ts';
import {
  computeEffectiveStockForAdjustment,
  ensureStarterMedicationReminderForUser,
  inferFrequencyLabel,
  normalizeDailyReminderTimes,
  normalizeRefillTrackerConfig,
  sanitizeMedicineBoxPhotoUri,
} from './src/services/medication-reminders-service.ts';
import {
  createReferralInvite,
  ensureUserReferralCode,
  processReferralOnBookingCompletion,
  regenerateUserReferralCode,
  registerUserWithReferralCode,
  validateReferralCodeForUser,
} from './src/services/referral-engine.ts';
import { queryCareGuides } from './src/services/care-guides-catalog.ts';
import { maskMobileNumber, maskPhoneNumbersInPayload } from './src/utils/phone-mask.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

const emergencyDispatchRateMap = new Map<string, number[]>();

function checkEmergencyRateLimit(clientKey: string): boolean {
  const now = Date.now();
  const windowMs = 60_000;
  const maxPerMinute = 8;
  const timestamps = (emergencyDispatchRateMap.get(clientKey) || []).filter((ts) => now - ts < windowMs);
  if (timestamps.length >= maxPerMinute) {
    emergencyDispatchRateMap.set(clientKey, timestamps);
    return false;
  }
  timestamps.push(now);
  emergencyDispatchRateMap.set(clientKey, timestamps);
  return true;
}

async function findNearbyEmergencyResponders(lat: number, lng: number) {
  await ensureSeeded();
  const [activeProviders, activeStaff] = await Promise.all([
    db
      .select()
      .from(providers)
      .where(
        and(
          eq(providers.isActive, true),
          inArray(providers.providerType, ['ambulance', 'hospital', 'clinic', 'doctor'])
        )
      ),
    db
      .select()
      .from(staffProfiles)
      .where(inArray(staffProfiles.availabilityStatus, ['available', 'on_duty'])),
  ]);

  const toDistanceEta = (targetLat: number, targetLng: number, isAmbulance: boolean) => {
    const distanceKm = Math.round((haversineMeters(lat, lng, targetLat, targetLng) / 1000) * 10) / 10;
    const speedFactor = isAmbulance ? 2.6 : 3.4;
    const etaMinutes = Math.max(4, Math.min(90, Math.round(distanceKm * speedFactor + 3)));
    return { distanceKm, etaMinutes };
  };

  const ambulances = activeProviders
    .filter((p) => p.providerType === 'ambulance')
    .map((p) => {
      const { distanceKm, etaMinutes } = toDistanceEta(p.lat, p.lng, true);
      return {
        providerId: p.id,
        code: p.providerCode,
        name: p.name,
        responderType: 'ambulance',
        specialtyOrQualification: p.specialties[0] || p.licenceType,
        locality: `${p.locality}, ${p.city}`,
        distanceKm,
        etaMinutes,
        availabilityStatus: 'ready_dispatch',
      };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const medicalProviders = activeProviders
    .filter((p) => p.providerType !== 'ambulance')
    .map((p) => {
      const { distanceKm, etaMinutes } = toDistanceEta(p.lat, p.lng, false);
      return {
        providerId: p.id,
        code: p.providerCode,
        name: p.name,
        responderType: p.providerType,
        specialtyOrQualification: p.specialties[0] || p.licenceType,
        locality: `${p.locality}, ${p.city}`,
        distanceKm,
        etaMinutes,
        availabilityStatus: 'active',
      };
    });

  const staffResponders = activeStaff.map((s) => {
    const { distanceKm, etaMinutes } = toDistanceEta(s.lat, s.lng, false);
    return {
      providerId: null,
      code: s.staffCode,
      name: s.fullName,
      responderType: s.category === 'bsc_nursing' || s.category === 'gnm' || s.category === 'anm' ? 'nurse_responder' : 'care_responder',
      specialtyOrQualification: s.qualification,
      locality: `${s.serviceArea}, ${s.city}`,
      distanceKm,
      etaMinutes,
      availabilityStatus: s.availabilityStatus,
    };
  });

  const responders = [...medicalProviders, ...staffResponders]
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, 6);

  return { ambulances, responders };
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const staffAvailabilityEvents = new EventEmitter();
  staffAvailabilityEvents.setMaxListeners(100);

  interface CoordinatorSocketSession {
    userId: string;
    role: string;
    fullName: string;
    subscribedCustomerId: string;
  }
  const coordinatorSockets = new Map<WebSocket, CoordinatorSocketSession>();

  const broadcastCoordinatorPayload = (customerUserId: string, payload: Record<string, unknown>) => {
    const serialized = JSON.stringify(maskPhoneNumbersInPayload(payload));
    for (const [sock, session] of coordinatorSockets.entries()) {
      if (sock.readyState !== WebSocket.OPEN) continue;
      const isOps = ['operations', 'super_admin'].includes(session.role);
      if (session.subscribedCustomerId === customerUserId || isOps) {
        sock.send(serialized);
      }
    }
  };

  const emitStaffAvailabilityUpdate = (staff: {
    id: string;
    staffCode: string;
    availabilityStatus: string;
  }) => {
    staffAvailabilityEvents.emit('update', {
      staffId: staff.id,
      staffCode: staff.staffCode,
      availabilityStatus: staff.availabilityStatus,
      updatedAt: new Date().toISOString(),
    });
  };

  // Automatic PII protection: mask middle 4 digits of customer/staff phone numbers on all /api/v1 JSON responses
  app.use('/api/v1', (_req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = ((body: unknown) => {
      return originalJson(maskPhoneNumbersInPayload(body));
    }) as typeof res.json;
    next();
  });

  // Dedicated 8 MB parser for staff credential uploads to Firebase Cloud Storage
  app.post(
    '/api/v1/staff/documents',
    express.json({ limit: '8mb' }),
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
        if (!['staff', 'operations', 'super_admin'].includes(currentUser.role)) {
          return res.status(403).json({
            error: 'Switch to Staff, Operations, or Super Admin role to upload staff verification documents.',
          });
        }

        const { staffId, documentType, fileName, mimeType, fileBase64 } = req.body as {
          staffId?: string;
          documentType?: string;
          fileName?: string;
          mimeType?: string;
          fileBase64?: string;
        };

        if (!documentType || !fileName || !mimeType || !fileBase64) {
          return res.status(400).json({ error: 'Document type, file name, MIME type, and file payload are required.' });
        }

        let targetStaff;
        if (staffId) {
          const [found] = await db.select().from(staffProfiles).where(eq(staffProfiles.id, staffId)).limit(1);
          targetStaff = found;
        } else {
          const [ownStaff] = await db.select().from(staffProfiles).where(eq(staffProfiles.userId, currentUser.id)).limit(1);
          targetStaff = ownStaff;
          if (!targetStaff) {
            const [firstStaff] = await db.select().from(staffProfiles).limit(1);
            targetStaff = firstStaff;
          }
        }

        if (!targetStaff) {
          return res.status(404).json({ error: 'Target staff profile not found.' });
        }

        if (
          targetStaff.userId &&
          targetStaff.userId !== currentUser.id &&
          !['operations', 'super_admin'].includes(currentUser.role)
        ) {
          return res.status(403).json({
            error: 'Forbidden: You can only upload verification documents for your own staff profile.',
          });
        }

        const uploaded = await uploadStaffDocumentToStorage({
          staffCode: targetStaff.staffCode,
          documentType,
          originalFileName: fileName,
          mimeType,
          fileBase64,
          uploadedByKarncareId: currentUser.karncareId,
        });

        let docRecord;
        let compliance;
        try {
          const txResult = await withTransaction(async (tx) => {
            const [inserted] = await tx
              .insert(staffDocuments)
              .values({
                staffId: targetStaff.id,
                uploadedByUserId: currentUser.id,
                documentType,
                originalFileName: uploaded.sanitizedFileName,
                mimeType,
                fileSizeBytes: uploaded.fileSizeBytes,
                storageBucket: uploaded.storageBucket,
                storagePath: uploaded.storagePath,
                sha256Checksum: uploaded.sha256Checksum,
                verificationStatus: 'pending_admin_review',
              })
              .returning();

            const allStaffDocs = await tx
              .select()
              .from(staffDocuments)
              .where(eq(staffDocuments.staffId, targetStaff.id))
              .orderBy(desc(staffDocuments.createdAt));

            const summary = evaluateStaffDocumentCompliance(targetStaff.category, allStaffDocs);
            await tx
              .update(staffProfiles)
              .set({ verificationStatus: 'pending_review' })
              .where(eq(staffProfiles.id, targetStaff.id));

            return { inserted, summary };
          });
          docRecord = txResult.inserted;
          compliance = txResult.summary;
        } catch (dbErr) {
          await deleteStaffDocumentFromStorage(uploaded.storagePath).catch(() => {});
          throw dbErr;
        }

        await recordAuditLog({
          actorUserId: currentUser.id,
          actorKarncareId: currentUser.karncareId,
          action: 'STAFF_DOCUMENT_UPLOADED_FOR_VERIFICATION',
          entityType: 'staff_document',
          entityId: docRecord.id,
          details: {
            staffCode: targetStaff.staffCode,
            documentType,
            storageBucket: uploaded.storageBucket,
            fileSizeBytes: uploaded.fileSizeBytes,
          },
        });

        res.json({ document: docRecord, compliance });
      } catch (error: unknown) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'Document upload failed' });
      }
    }
  );

  app.get('/api/v1/staff/documents', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['staff', 'operations', 'super_admin'].includes(currentUser.role)) {
        return res.status(403).json({
          error: 'Forbidden: Only Staff, Operations, or Super Admin can inspect staff verification records.',
        });
      }

      const requestedStaffId = typeof req.query.staffId === 'string' ? req.query.staffId : undefined;
      const requestedStatus = typeof req.query.status === 'string' ? req.query.status : undefined;

      let targetStaff;
      if (requestedStaffId) {
        const [found] = await db.select().from(staffProfiles).where(eq(staffProfiles.id, requestedStaffId)).limit(1);
        targetStaff = found;
        if (!targetStaff) {
          return res.status(404).json({ error: 'Staff profile not found.' });
        }
        if (
          targetStaff.userId &&
          targetStaff.userId !== currentUser.id &&
          !['operations', 'super_admin'].includes(currentUser.role)
        ) {
          return res.status(403).json({
            error: 'Forbidden: Cannot view another staff member verification queue.',
          });
        }
      }

      const filters = [];
      if (targetStaff) filters.push(eq(staffDocuments.staffId, targetStaff.id));
      if (requestedStatus) filters.push(eq(staffDocuments.verificationStatus, requestedStatus));

      const documents =
        filters.length > 0
          ? await db
              .select()
              .from(staffDocuments)
              .where(filters.length === 1 ? filters[0] : and(...filters))
              .orderBy(desc(staffDocuments.createdAt))
          : await db.select().from(staffDocuments).orderBy(desc(staffDocuments.createdAt));

      const compliance = targetStaff
        ? evaluateStaffDocumentCompliance(targetStaff.category, documents)
        : null;

      res.json({ documents, compliance });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load staff documents' });
    }
  });

  // Dedicated 8 MB parser for customer medical record uploads (lab reports & prescriptions)
  app.post(
    '/api/v1/medical-records',
    express.json({ limit: '8mb' }),
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
        const {
          recordType,
          title,
          issuerName,
          recordDate,
          clinicalNotes,
          patientId,
          bookingId,
          fileName,
          mimeType,
          fileBase64,
        } = req.body as {
          recordType?: string;
          title?: string;
          issuerName?: string;
          recordDate?: string;
          clinicalNotes?: string;
          patientId?: string | null;
          bookingId?: string | null;
          fileName?: string;
          mimeType?: string;
          fileBase64?: string;
        };

        if (!recordType || !['lab_report', 'prescription'].includes(recordType)) {
          return res.status(400).json({ error: 'Record type must be "lab_report" or "prescription".' });
        }

        const cleanedTitle = String(title || '').trim().slice(0, 160);
        const cleanedIssuer = String(issuerName || '').trim().slice(0, 140);
        const cleanedDate = String(recordDate || new Date().toISOString().slice(0, 10)).trim();
        const cleanedNotes = String(clinicalNotes || '').trim().slice(0, 2000);

        if (cleanedTitle.length < 3 || cleanedIssuer.length < 2) {
          return res.status(400).json({
            error: 'Record title and issuing diagnostic lab or clinician name are required.',
          });
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanedDate)) {
          return res.status(400).json({ error: 'Valid record date (YYYY-MM-DD) is required.' });
        }
        if (!fileName || !mimeType || !fileBase64) {
          return res.status(400).json({ error: 'Lab report or prescription file attachment is required.' });
        }

        const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);
        let resolvedPatientId: string | null = null;
        if (patientId && typeof patientId === 'string') {
          const [pat] = await db
            .select()
            .from(patientProfiles)
            .where(eq(patientProfiles.id, patientId))
            .limit(1);
          if (!pat) {
            return res.status(404).json({ error: 'Selected patient profile not found.' });
          }
          let isFamily = false;
          if (pat.customerUserId !== currentUser.id && !isOpsOrAdmin) {
            const fam = await db
              .select()
              .from(familyAccess)
              .where(and(eq(familyAccess.patientId, pat.id), eq(familyAccess.ownerUserId, currentUser.id)))
              .limit(1);
            isFamily = fam.length > 0;
          }
          if (pat.customerUserId !== currentUser.id && !isFamily && !isOpsOrAdmin) {
            return res.status(403).json({
              error: 'Forbidden: Cannot upload medical records to another customer patient profile.',
            });
          }
          resolvedPatientId = pat.id;
        }

        let resolvedBookingId: string | null = null;
        if (bookingId && typeof bookingId === 'string') {
          const [bk] = await db.select().from(bookings).where(eq(bookings.id, bookingId)).limit(1);
          if (!bk) {
            return res.status(404).json({ error: 'Linked booking not found.' });
          }
          if (bk.customerUserId !== currentUser.id && !isOpsOrAdmin) {
            return res.status(403).json({ error: 'Forbidden: Cannot attach record to another customer booking.' });
          }
          resolvedBookingId = bk.id;
        }

        const stored = await storeMedicalRecordFile({
          karncareId: currentUser.karncareId,
          recordType,
          originalFileName: fileName,
          mimeType,
          fileBase64,
        });

        const recordCode = `MED-2026-${Math.floor(1000 + Math.random() * 8999)}`;
        const [inserted] = await db
          .insert(medicalRecords)
          .values({
            recordCode,
            customerUserId: currentUser.id,
            patientId: resolvedPatientId,
            bookingId: resolvedBookingId,
            recordType,
            title: cleanedTitle,
            issuerName: cleanedIssuer,
            recordDate: cleanedDate,
            clinicalNotes: cleanedNotes,
            originalFileName: stored.sanitizedFileName,
            mimeType,
            fileSizeBytes: stored.fileSizeBytes,
            storageBackend: stored.storageBackend,
            storagePath: stored.storagePath,
            encryptedPayload: stored.encryptedPayload,
            sha256Checksum: stored.sha256Checksum,
          })
          .returning({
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
          });

        await recordAuditLog({
          actorUserId: currentUser.id,
          actorKarncareId: currentUser.karncareId,
          action: 'MEDICAL_RECORD_UPLOADED',
          entityType: 'medical_record',
          entityId: inserted.recordCode,
          details: {
            recordType: inserted.recordType,
            recordDate: inserted.recordDate,
            storageBackend: inserted.storageBackend,
            fileSizeBytes: inserted.fileSizeBytes,
          },
        });

        res.status(201).json({ medicalRecord: inserted });
      } catch (error: unknown) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'Medical record upload failed' });
      }
    }
  );

  // Daily Medication Reminders (Prescription-linked + Medicine Box Camera Photo URI)
  app.post(
    '/api/v1/medication-reminders',
    express.json({ limit: '4mb' }),
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
        const {
          medicationName,
          dosageInstructions,
          reminderTimes,
          frequencyLabel,
          medicalRecordId,
          patientId,
          boxPhotoDataUrl,
          stockUnitsRemaining,
          packSizeUnits,
          unitsPerDose,
          refillAlertDaysBefore,
        } = req.body as {
          medicationName?: string;
          dosageInstructions?: string;
          reminderTimes?: string[];
          frequencyLabel?: string;
          medicalRecordId?: string | null;
          patientId?: string | null;
          boxPhotoDataUrl?: string | null;
          stockUnitsRemaining?: number | string | null;
          packSizeUnits?: number | string | null;
          unitsPerDose?: number | string | null;
          refillAlertDaysBefore?: number | string | null;
        };

        const cleanedName = String(medicationName || '').trim().slice(0, 160);
        const cleanedDosage = String(dosageInstructions || '').trim().slice(0, 400);
        if (cleanedName.length < 2) {
          return res.status(400).json({
            error: 'Medication name must be at least 2 characters.',
          });
        }

        const normalizedTimes = normalizeDailyReminderTimes(reminderTimes);
        const normalizedFreq = inferFrequencyLabel(normalizedTimes, frequencyLabel);
        const safePhotoUri = sanitizeMedicineBoxPhotoUri(boxPhotoDataUrl);
        const refillConfig = normalizeRefillTrackerConfig({
          stockUnitsRemaining,
          packSizeUnits,
          unitsPerDose,
          refillAlertDaysBefore,
        });

        const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);

        let resolvedPatientId: string | null = null;
        if (patientId && typeof patientId === 'string') {
          const [pat] = await db
            .select()
            .from(patientProfiles)
            .where(eq(patientProfiles.id, patientId))
            .limit(1);
          if (!pat) {
            return res.status(404).json({ error: 'Selected patient profile not found.' });
          }
          let isFamily = false;
          if (pat.customerUserId !== currentUser.id && !isOpsOrAdmin) {
            const fam = await db
              .select()
              .from(familyAccess)
              .where(and(eq(familyAccess.patientId, pat.id), eq(familyAccess.ownerUserId, currentUser.id)))
              .limit(1);
            isFamily = fam.length > 0;
          }
          if (pat.customerUserId !== currentUser.id && !isFamily && !isOpsOrAdmin) {
            return res.status(403).json({
              error: 'Forbidden: Cannot create medication reminders for another customer patient profile.',
            });
          }
          resolvedPatientId = pat.id;
        }

        let resolvedRecordId: string | null = null;
        if (medicalRecordId && typeof medicalRecordId === 'string') {
          const [rx] = await db
            .select()
            .from(medicalRecords)
            .where(eq(medicalRecords.id, medicalRecordId))
            .limit(1);
          if (!rx) {
            return res.status(404).json({ error: 'Linked prescription record not found.' });
          }
          if (rx.recordType !== 'prescription') {
            return res.status(400).json({ error: 'Medication reminders can only be linked to prescriptions.' });
          }
          let isRxFamily = false;
          if (rx.patientId && rx.customerUserId !== currentUser.id && !isOpsOrAdmin) {
            const fam = await db
              .select()
              .from(familyAccess)
              .where(and(eq(familyAccess.patientId, rx.patientId), eq(familyAccess.ownerUserId, currentUser.id)))
              .limit(1);
            isRxFamily = fam.length > 0;
          }
          if (rx.customerUserId !== currentUser.id && !isRxFamily && !isOpsOrAdmin) {
            return res.status(403).json({
              error: 'Forbidden: Cannot link a medication reminder to another customer prescription.',
            });
          }
          resolvedRecordId = rx.id;
          if (!resolvedPatientId && rx.patientId) {
            resolvedPatientId = rx.patientId;
          }
        }

        const reminderCode = `MEDR-2026-${Math.floor(1000 + Math.random() * 8999)}`;
        const nowTs = new Date();
        const [reminder] = await db
          .insert(medicationReminders)
          .values({
            reminderCode,
            customerUserId: currentUser.id,
            patientId: resolvedPatientId,
            medicalRecordId: resolvedRecordId,
            medicationName: cleanedName,
            dosageInstructions: cleanedDosage,
            reminderTimes: normalizedTimes,
            frequencyLabel: normalizedFreq,
            boxPhotoUri: safePhotoUri,
            stockUnitsRemaining: refillConfig.stockUnitsRemaining,
            packSizeUnits: refillConfig.packSizeUnits,
            unitsPerDose: refillConfig.unitsPerDose,
            refillAlertDaysBefore: refillConfig.refillAlertDaysBefore,
            stockUpdatedAt: refillConfig.stockUnitsRemaining !== null ? nowTs : null,
            isActive: true,
          })
          .returning();

        await recordAuditLog({
          actorUserId: currentUser.id,
          actorKarncareId: currentUser.karncareId,
          action: 'MEDICATION_REMINDER_CREATED',
          entityType: 'medication_reminder',
          entityId: reminder.reminderCode,
          details: {
            medicationName: reminder.medicationName,
            reminderTimes: reminder.reminderTimes,
            hasPrescriptionLink: Boolean(reminder.medicalRecordId),
            hasBoxPhoto: Boolean(reminder.boxPhotoUri),
            stockUnitsRemaining: reminder.stockUnitsRemaining,
            unitsPerDose: reminder.unitsPerDose,
            refillAlertDaysBefore: reminder.refillAlertDaysBefore,
          },
        });

        res.status(201).json({ reminder });
      } catch (error: unknown) {
        res.status(400).json({
          error: error instanceof Error ? error.message : 'Failed to create medication reminder',
        });
      }
    }
  );

  app.patch(
    '/api/v1/medication-reminders/:id',
    express.json({ limit: '4mb' }),
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
        const [existing] = await db
          .select()
          .from(medicationReminders)
          .where(eq(medicationReminders.id, req.params.id))
          .limit(1);

        if (!existing) {
          return res.status(404).json({ error: 'Medication reminder not found.' });
        }

        const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);
        let isAuthorizedFamily = false;
        if (existing.patientId && existing.customerUserId !== currentUser.id && !isOpsOrAdmin) {
          const fam = await db
            .select()
            .from(familyAccess)
            .where(
              and(
                eq(familyAccess.patientId, existing.patientId),
                eq(familyAccess.ownerUserId, currentUser.id)
              )
            )
            .limit(1);
          isAuthorizedFamily = fam.length > 0;
        }
        if (existing.customerUserId !== currentUser.id && !isAuthorizedFamily && !isOpsOrAdmin) {
          return res.status(403).json({
            error: 'Forbidden: Only the owner, authorised family member, or Operations can update this reminder.',
          });
        }

        const {
          medicationName,
          dosageInstructions,
          reminderTimes,
          frequencyLabel,
          isActive,
          markTaken,
          boxPhotoDataUrl,
          clearPhoto,
          stockUnitsRemaining,
          packSizeUnits,
          unitsPerDose,
          refillAlertDaysBefore,
          addRefillUnits,
        } = req.body as {
          medicationName?: string;
          dosageInstructions?: string;
          reminderTimes?: string[];
          frequencyLabel?: string;
          isActive?: boolean;
          markTaken?: boolean;
          boxPhotoDataUrl?: string | null;
          clearPhoto?: boolean;
          stockUnitsRemaining?: number | string | null;
          packSizeUnits?: number | string | null;
          unitsPerDose?: number | string | null;
          refillAlertDaysBefore?: number | string | null;
          addRefillUnits?: number | string | null;
        };

        const nextTimes =
          reminderTimes !== undefined ? normalizeDailyReminderTimes(reminderTimes) : existing.reminderTimes;
        const nextFreq =
          reminderTimes !== undefined || frequencyLabel !== undefined
            ? inferFrequencyLabel(nextTimes, frequencyLabel)
            : existing.frequencyLabel;

        let nextPhotoUri = existing.boxPhotoUri;
        if (clearPhoto) {
          nextPhotoUri = '';
        } else if (boxPhotoDataUrl !== undefined && boxPhotoDataUrl !== null && boxPhotoDataUrl !== '') {
          nextPhotoUri = sanitizeMedicineBoxPhotoUri(boxPhotoDataUrl);
        }

        const nextMedName =
          medicationName !== undefined ? String(medicationName).trim().slice(0, 160) : existing.medicationName;
        if (nextMedName.length < 2) {
          return res.status(400).json({ error: 'Medication name must be at least 2 characters.' });
        }

        const refillConfig = normalizeRefillTrackerConfig(
          {
            stockUnitsRemaining,
            packSizeUnits,
            unitsPerDose,
            refillAlertDaysBefore,
          },
          {
            stockUnitsRemaining: existing.stockUnitsRemaining,
            packSizeUnits: existing.packSizeUnits,
            unitsPerDose: existing.unitsPerDose,
            refillAlertDaysBefore: existing.refillAlertDaysBefore,
          }
        );

        let nextStockUnits = refillConfig.stockUnitsRemaining;
        let nextStockUpdatedAt = existing.stockUpdatedAt;
        const nowTs = new Date();

        if (stockUnitsRemaining !== undefined) {
          nextStockUpdatedAt = nextStockUnits !== null ? nowTs : null;
        } else if (addRefillUnits !== undefined && addRefillUnits !== null && addRefillUnits !== '') {
          const added = Number(addRefillUnits);
          if (!Number.isFinite(added) || added <= 0 || added > 10000) {
            return res.status(400).json({ error: 'Refill quantity must be between 1 and 10,000 units.' });
          }
          const currentEffective =
            existing.stockUnitsRemaining !== null
              ? computeEffectiveStockForAdjustment({
                  stockUnitsRemaining: existing.stockUnitsRemaining,
                  unitsPerDose: refillConfig.unitsPerDose,
                  reminderTimesCount: nextTimes.length,
                  stockUpdatedAt: existing.stockUpdatedAt,
                  now: nowTs,
                })
              : 0;
          nextStockUnits = Math.min(10000, Math.round((currentEffective + added) * 100) / 100);
          nextStockUpdatedAt = nowTs;
        } else if (markTaken && existing.stockUnitsRemaining !== null) {
          const currentEffective = computeEffectiveStockForAdjustment({
            stockUnitsRemaining: existing.stockUnitsRemaining,
            unitsPerDose: refillConfig.unitsPerDose,
            reminderTimesCount: nextTimes.length,
            stockUpdatedAt: existing.stockUpdatedAt,
            now: nowTs,
          });
          nextStockUnits = Math.max(0, Math.round((currentEffective - refillConfig.unitsPerDose) * 100) / 100);
          nextStockUpdatedAt = nowTs;
        }

        const [updated] = await db
          .update(medicationReminders)
          .set({
            medicationName: nextMedName,
            dosageInstructions:
              dosageInstructions !== undefined
                ? String(dosageInstructions).trim().slice(0, 400)
                : existing.dosageInstructions,
            reminderTimes: nextTimes,
            frequencyLabel: nextFreq,
            isActive: typeof isActive === 'boolean' ? isActive : existing.isActive,
            boxPhotoUri: nextPhotoUri,
            stockUnitsRemaining: nextStockUnits,
            packSizeUnits: refillConfig.packSizeUnits,
            unitsPerDose: refillConfig.unitsPerDose,
            refillAlertDaysBefore: refillConfig.refillAlertDaysBefore,
            stockUpdatedAt: nextStockUpdatedAt,
            lastTakenAt: markTaken ? nowTs : existing.lastTakenAt,
            updatedAt: nowTs,
          })
          .where(eq(medicationReminders.id, existing.id))
          .returning();

        await recordAuditLog({
          actorUserId: currentUser.id,
          actorKarncareId: currentUser.karncareId,
          action: 'MEDICATION_REMINDER_UPDATED',
          entityType: 'medication_reminder',
          entityId: updated.reminderCode,
          details: {
            isActive: updated.isActive,
            markedTaken: Boolean(markTaken),
            hasBoxPhoto: Boolean(updated.boxPhotoUri),
            stockUnitsRemaining: updated.stockUnitsRemaining,
            addedRefillUnits: addRefillUnits ? Number(addRefillUnits) : null,
          },
        });

        res.json({ reminder: updated });
      } catch (error: unknown) {
        res.status(400).json({
          error: error instanceof Error ? error.message : 'Failed to update medication reminder',
        });
      }
    }
  );

  app.delete('/api/v1/medication-reminders/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const [existing] = await db
        .select()
        .from(medicationReminders)
        .where(eq(medicationReminders.id, req.params.id))
        .limit(1);

      if (!existing) {
        return res.status(404).json({ error: 'Medication reminder not found.' });
      }

      const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);
      if (existing.customerUserId !== currentUser.id && !isOpsOrAdmin) {
        return res.status(403).json({
          error: 'Forbidden: Only the reminder owner or Operations can delete this reminder.',
        });
      }

      await db.delete(medicationReminders).where(eq(medicationReminders.id, existing.id));

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'MEDICATION_REMINDER_DELETED',
        entityType: 'medication_reminder',
        entityId: existing.reminderCode,
      });

      res.json({ deletedId: existing.id });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to delete medication reminder',
      });
    }
  });

  app.use(express.json({ limit: '1mb' }));

  // Health Check
  app.get('/api/v1/health', (_req, res) => {
    res.json({ status: 'ok', service: 'karncare-api', region: 'asia-south1' });
  });

  // Care Guides Educational Home Nursing Video Catalog
  app.get('/api/v1/care-guides', (req, res) => {
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const guides = queryCareGuides({ category, q });
    res.json({ guides, total: guides.length });
  });

  // Real-Time Server-Sent Events (SSE) stream for live staff On-Duty / Off-Duty status sync
  app.get('/api/v1/events/staff-availability', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    res.write(': connected\n\n');

    const onUpdate = (payload: {
      staffId: string;
      staffCode: string;
      availabilityStatus: string;
      updatedAt: string;
    }) => {
      res.write(`event: staff_availability\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    staffAvailabilityEvents.on('update', onUpdate);
    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(keepAlive);
      staffAvailabilityEvents.off('update', onUpdate);
    });
  });

  // Immediate Staff On-Duty / Off-Duty Availability Toggle
  app.patch('/api/v1/staff/availability', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['staff', 'operations', 'super_admin'].includes(currentUser.role)) {
        return res.status(403).json({
          error: 'Forbidden: Switch to Staff, Operations, or Super Admin role to change duty availability.',
        });
      }

      const { staffId, availabilityStatus } = req.body as {
        staffId?: string;
        availabilityStatus?: string;
      };

      if (!availabilityStatus || !['on_duty', 'off_duty'].includes(availabilityStatus)) {
        return res.status(400).json({
          error: "Invalid availability status. Expected 'on_duty' or 'off_duty'.",
        });
      }

      let targetStaff;
      if (staffId) {
        const [found] = await db.select().from(staffProfiles).where(eq(staffProfiles.id, staffId)).limit(1);
        targetStaff = found;
      } else {
        const [ownStaff] = await db
          .select()
          .from(staffProfiles)
          .where(eq(staffProfiles.userId, currentUser.id))
          .limit(1);
        targetStaff = ownStaff;
        if (!targetStaff) {
          const allStaff = await db.select().from(staffProfiles);
          targetStaff = allStaff.find((s) => !s.userId) ?? allStaff[0];
        }
      }

      if (!targetStaff) {
        return res.status(404).json({ error: 'Staff profile not found.' });
      }

      const isAdminOrOps = ['operations', 'super_admin'].includes(currentUser.role);
      if (targetStaff.userId && targetStaff.userId !== currentUser.id && !isAdminOrOps) {
        return res.status(403).json({
          error: 'Forbidden: You can only update availability for your own staff profile or an unassigned shift profile.',
        });
      }

      if (targetStaff.availabilityStatus === 'suspended' && !isAdminOrOps) {
        return res.status(403).json({
          error: 'Suspended staff accounts require Operations clearance before marking On-Duty.',
        });
      }

      if (availabilityStatus === 'off_duty' && !isAdminOrOps) {
        const active24hDuty = await db
          .select({ id: dutySessions.id })
          .from(dutySessions)
          .where(
            and(
              eq(dutySessions.staffId, targetStaff.id),
              eq(dutySessions.is24HourDuty, true),
              inArray(dutySessions.status, ['active', 'replacement_pending'])
            )
          )
          .limit(1);

        if (active24hDuty.length > 0) {
          return res.status(409).json({
            error:
              '24-Hour Duty Policy: Cannot mark Off-Duty during an active 24-hour assignment. Submit a replacement request or await Operations closure.',
          });
        }
      }

      const previousStatus = targetStaff.availabilityStatus;
      const [updatedStaff] = await db
        .update(staffProfiles)
        .set({ availabilityStatus })
        .where(eq(staffProfiles.id, targetStaff.id))
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'STAFF_AVAILABILITY_UPDATED',
        entityType: 'staff_profile',
        entityId: updatedStaff.staffCode,
        details: {
          previousStatus,
          availabilityStatus: updatedStaff.availabilityStatus,
          staffId: updatedStaff.id,
        },
      });

      emitStaffAvailabilityUpdate({
        id: updatedStaff.id,
        staffCode: updatedStaff.staffCode,
        availabilityStatus: updatedStaff.availabilityStatus,
      });

      res.json({
        staff: {
          id: updatedStaff.id,
          staffCode: updatedStaff.staffCode,
          fullName: updatedStaff.fullName,
          availabilityStatus: updatedStaff.availabilityStatus,
        },
      });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update staff availability',
      });
    }
  });

  // Staff Shift Calendar: Request Specific Time Slot or Day Off for Admin Approval
  app.post('/api/v1/staff/shift-requests', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['staff', 'operations', 'super_admin'].includes(currentUser.role)) {
        return res.status(403).json({
          error: 'Forbidden: Switch to Staff, Operations, or Super Admin role to submit shift requests.',
        });
      }

      const { staffId, requestType, requestDate, shiftSlot, startTime, endTime, reason } = req.body as {
        staffId?: string;
        requestType?: string;
        requestDate?: string;
        shiftSlot?: string;
        startTime?: string;
        endTime?: string;
        reason?: string;
      };

      if (!requestType || !['shift_slot', 'day_off'].includes(requestType)) {
        return res.status(400).json({ error: "Invalid requestType. Expected 'shift_slot' or 'day_off'." });
      }
      if (!requestDate || !/^\d{4}-\d{2}-\d{2}$/.test(requestDate)) {
        return res.status(400).json({ error: 'Valid requestDate (YYYY-MM-DD) is required.' });
      }
      const parsedDate = new Date(`${requestDate}T00:00:00Z`);
      if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== requestDate) {
        return res.status(400).json({ error: 'Invalid calendar date supplied.' });
      }

      const allowedSlots = ['morning_8h', 'day_12h', 'night_12h', 'full_day_24h', 'full_day_off', 'custom_window'];
      const normalizedSlot = shiftSlot && allowedSlots.includes(shiftSlot)
        ? shiftSlot
        : requestType === 'day_off'
          ? 'full_day_off'
          : 'day_12h';

      const normalizedStart =
        startTime && /^\d{2}:\d{2}$/.test(startTime)
          ? startTime
          : requestType === 'day_off'
            ? '00:00'
            : '08:00';
      const normalizedEnd =
        endTime && /^\d{2}:\d{2}$/.test(endTime)
          ? endTime
          : requestType === 'day_off'
            ? '23:59'
            : '20:00';

      const cleanedReason = String(reason || '').trim().slice(0, 400);
      if (requestType === 'day_off' && cleanedReason.length < 3) {
        return res.status(400).json({ error: 'Please include a short reason for your day-off request.' });
      }

      let targetStaff;
      if (staffId) {
        const [found] = await db.select().from(staffProfiles).where(eq(staffProfiles.id, staffId)).limit(1);
        targetStaff = found;
      } else {
        const [ownStaff] = await db
          .select()
          .from(staffProfiles)
          .where(eq(staffProfiles.userId, currentUser.id))
          .limit(1);
        targetStaff = ownStaff;
        if (!targetStaff) {
          const allStaff = await db.select().from(staffProfiles);
          targetStaff = allStaff.find((s) => !s.userId) ?? allStaff[0];
        }
      }

      if (!targetStaff) {
        return res.status(404).json({ error: 'Target staff profile not found.' });
      }

      const isAdminOrOps = ['operations', 'super_admin'].includes(currentUser.role);
      if (targetStaff.userId && targetStaff.userId !== currentUser.id && !isAdminOrOps) {
        return res.status(403).json({
          error: 'Forbidden: You can only submit shift requests for your own staff profile or an unassigned roster profile.',
        });
      }

      const existingSameDate = await db
        .select()
        .from(staffShiftRequests)
        .where(
          and(
            eq(staffShiftRequests.staffId, targetStaff.id),
            eq(staffShiftRequests.requestDate, requestDate),
            inArray(staffShiftRequests.status, ['pending_approval', 'approved'])
          )
        );

      const hasDuplicateOrConflict = existingSameDate.some(
        (r) =>
          r.requestType === 'day_off' ||
          requestType === 'day_off' ||
          r.shiftSlot === normalizedSlot
      );

      if (hasDuplicateOrConflict) {
        return res.status(409).json({
          error: `A pending or approved shift/day-off request already exists for ${targetStaff.fullName} on ${requestDate}.`,
        });
      }

      const requestCode = `SHF-2026-${Math.floor(1000 + Math.random() * 8999)}`;
      const [created] = await db
        .insert(staffShiftRequests)
        .values({
          requestCode,
          staffId: targetStaff.id,
          requestedByUserId: currentUser.id,
          requestType,
          requestDate,
          shiftSlot: normalizedSlot,
          startTime: normalizedStart,
          endTime: normalizedEnd,
          reason: cleanedReason,
          status: 'pending_approval',
        })
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'STAFF_SHIFT_REQUEST_CREATED',
        entityType: 'staff_shift_request',
        entityId: created.requestCode,
        details: {
          staffCode: targetStaff.staffCode,
          requestType,
          requestDate,
          shiftSlot: normalizedSlot,
          startTime: normalizedStart,
          endTime: normalizedEnd,
        },
      });

      res.status(201).json({ shiftRequest: created });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to create shift request',
      });
    }
  });

  app.patch('/api/v1/staff/shift-requests/:id/cancel', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['staff', 'operations', 'super_admin'].includes(currentUser.role)) {
        return res.status(403).json({ error: 'Forbidden: Staff or Admin role required.' });
      }

      const [existing] = await db
        .select()
        .from(staffShiftRequests)
        .where(eq(staffShiftRequests.id, req.params.id))
        .limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Shift request not found.' });
      }

      const isAdminOrOps = ['operations', 'super_admin'].includes(currentUser.role);
      if (existing.requestedByUserId !== currentUser.id && !isAdminOrOps) {
        const [staffRow] = await db
          .select()
          .from(staffProfiles)
          .where(eq(staffProfiles.id, existing.staffId))
          .limit(1);
        if (staffRow?.userId && staffRow.userId !== currentUser.id) {
          return res.status(403).json({ error: 'Forbidden: Cannot cancel another staff member request.' });
        }
      }

      if (existing.status !== 'pending_approval') {
        return res.status(409).json({
          error: `Only pending requests can be cancelled (current status: ${existing.status}).`,
        });
      }

      const [updated] = await db
        .update(staffShiftRequests)
        .set({ status: 'cancelled' })
        .where(eq(staffShiftRequests.id, existing.id))
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'STAFF_SHIFT_REQUEST_CANCELLED',
        entityType: 'staff_shift_request',
        entityId: updated.requestCode,
      });

      res.json({ shiftRequest: updated });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to cancel shift request',
      });
    }
  });

  // Admin: Approve or Reject Staff Shift Slot / Day-Off Request
  app.patch('/api/v1/admin/shift-requests/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'ADMIN_SHIFT_REQUEST_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can approve or reject shift requests.',
        });
      }

      const { decision, reviewNotes } = req.body as {
        decision?: string;
        reviewNotes?: string;
      };

      if (!decision || !['approved', 'rejected'].includes(decision)) {
        return res.status(400).json({ error: "Invalid decision. Expected 'approved' or 'rejected'." });
      }
      const trimmedNotes = String(reviewNotes || '').trim().slice(0, 400);
      if (decision === 'rejected' && !trimmedNotes) {
        return res.status(400).json({ error: 'Please provide review remarks when rejecting a shift request.' });
      }

      const [existing] = await db
        .select()
        .from(staffShiftRequests)
        .where(eq(staffShiftRequests.id, req.params.id))
        .limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Shift request not found.' });
      }

      const [updated] = await db
        .update(staffShiftRequests)
        .set({
          status: decision,
          reviewedByUserId: currentUser.id,
          reviewNotes: trimmedNotes || (decision === 'approved' ? 'Approved by Operations Control Room' : ''),
          reviewedAt: new Date(),
        })
        .where(eq(staffShiftRequests.id, existing.id))
        .returning();

      res.locals.auditAction = 'ADMIN_SHIFT_REQUEST_REVIEWED';
      res.locals.auditEntityType = 'staff_shift_request';
      res.locals.auditEntityId = updated.requestCode;
      res.json({ shiftRequest: updated });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to review shift request',
      });
    }
  });

  // Public Marketplace Catalog (strictly excludes private staff docs, bank info, personal phone numbers)
  app.get('/api/v1/marketplace', async (_req, res) => {
    try {
      await ensureSeeded();
      const catalog = await getMarketplaceCatalog();
      const safeStaff = catalog.staff.map((s) => ({
        id: s.id,
        agencyId: s.agencyId,
        staffCode: s.staffCode,
        fullName: s.fullName,
        category: s.category,
        qualification: s.qualification,
        nursingCouncilRegNo: s.nursingCouncilRegNo,
        experienceYears: s.experienceYears,
        skills: s.skills,
        languages: s.languages,
        serviceArea: s.serviceArea,
        city: s.city,
        lat: s.lat,
        lng: s.lng,
        shift8hPaise: s.shift8hPaise,
        shift10hPaise: s.shift10hPaise,
        shift12hPaise: s.shift12hPaise,
        shift24hPaise: s.shift24hPaise,
        oneTimeVisitPaise: s.oneTimeVisitPaise,
        ratingAvg: s.ratingAvg,
        ratingCount: s.ratingCount,
        availabilityStatus: s.availabilityStatus,
        verificationStatus: s.verificationStatus,
        avatarUrl: s.avatarUrl,
      }));
      res.json({
        providers: catalog.providers,
        staff: safeStaff,
        services: catalog.services,
        agreements: catalog.agreements,
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unable to load marketplace catalog';
      res.status(500).json({ error: msg });
    }
  });

  // Authenticated Workspace Sync & Full Role Data
  app.get('/api/v1/workspace', requireAuth, async (req: AuthRequest, res) => {
    try {
      await ensureSeeded();
      const uid = req.user!.uid;
      const email = req.user!.email || `${uid}@karncare.in`;
      const name = (req.user!.name as string | undefined) || undefined;
      const currentUser = await getOrCreateUser(uid, email, name);
      await ensureStarterMedicalRecordsForUser({
        userId: currentUser.id,
        karncareId: currentUser.karncareId,
      });
      await ensureStarterMedicationReminderForUser({
        userId: currentUser.id,
      });
      const overview = await getWorkspaceOverview(currentUser.id, currentUser.role);
      res.json({ currentUser, ...overview });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unable to load workspace';
      res.status(500).json({ error: msg });
    }
  });

  // Update User Role / Language / Mobile OTP Verification
  app.post('/api/v1/auth/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const currentUser = await getOrCreateUser(uid, req.user!.email || '');
      const { role, preferredLanguage, mobile, fullName, verifyOtp, referralCode } = req.body as {
        role?: string;
        preferredLanguage?: string;
        mobile?: string;
        fullName?: string;
        verifyOtp?: string;
        referralCode?: string;
      };

      const allowedRoles = [
        'customer',
        'family_member',
        'staff',
        'doctor',
        'agency',
        'hospital',
        'clinic',
        'pharmacy',
        'vendor',
        'ambulance',
        'operations',
        'super_admin',
      ];
      const nextRole = role && allowedRoles.includes(role) ? role : currentUser.role;
      const nextLang =
        preferredLanguage && ['en', 'kn', 'hi', 'ta', 'te', 'ml'].includes(preferredLanguage)
          ? preferredLanguage
          : currentUser.preferredLanguage;

      const updated = await db
        .update(users)
        .set({
          role: nextRole,
          preferredLanguage: nextLang,
          mobile: typeof mobile === 'string' ? mobile.trim() : currentUser.mobile,
          fullName: typeof fullName === 'string' && fullName.trim() ? fullName.trim() : currentUser.fullName,
          mobileVerified: verifyOtp ? verifyOtp.length === 6 : currentUser.mobileVerified,
          updatedAt: new Date(),
        })
        .where(eq(users.id, currentUser.id))
        .returning();

      let referralRegistration = null;
      if (typeof referralCode === 'string' && referralCode.trim() && !currentUser.referredByCode) {
        referralRegistration = await registerUserWithReferralCode({
          userId: currentUser.id,
          referralCode,
        });
      }

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'PROFILE_ROLE_UPDATED',
        entityType: 'user',
        entityId: currentUser.karncareId,
        details: { role: nextRole, language: nextLang },
      });

      res.json({
        user: referralRegistration?.user || updated[0],
        referralEvent: referralRegistration?.referralEvent || null,
      });
    } catch (error: unknown) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Profile update failed' });
    }
  });

  // Accept Mandatory Agreement (OTP + Timestamp + Version)
  app.post('/api/v1/agreements/accept', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { agreementId, language, otpCode } = req.body as {
        agreementId: string;
        language: string;
        otpCode: string;
      };

      if (!agreementId || !otpCode || otpCode.trim().length !== 6) {
        return res.status(400).json({ error: 'Valid agreement ID and 6-digit OTP e-sign confirmation required.' });
      }

      const [agr] = await db.select().from(agreements).where(eq(agreements.id, agreementId)).limit(1);
      if (!agr) {
        return res.status(404).json({ error: 'Agreement version not found.' });
      }

      const [acceptance] = await db
        .insert(agreementAcceptances)
        .values({
          userId: currentUser.id,
          agreementId: agr.id,
          role: agr.role,
          version: agr.version,
          language: ['en', 'kn', 'hi'].includes(language) ? language : 'en',
          otpConfirmed: true,
        })
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'AGREEMENT_ACCEPTED',
        entityType: 'agreement',
        entityId: `${agr.role}:${agr.version}`,
        details: { language: acceptance.language, otpConfirmed: true },
      });

      res.json({ acceptance });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to record agreement acceptance' });
    }
  });

  // Create Patient Profile & Family Access
  app.post('/api/v1/patients', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const {
        patientName,
        age,
        gender,
        mobilityStatus,
        medicalNotes,
        locality,
        address,
        emergencyContactName,
        emergencyContactPhone,
        familyMemberName,
        familyMemberMobile,
        relationship,
      } = req.body;

      if (!patientName || !address || !emergencyContactName || !emergencyContactPhone) {
        return res.status(400).json({ error: 'Patient name, address, and emergency contact are required.' });
      }

      const [patient] = await db
        .insert(patientProfiles)
        .values({
          customerUserId: currentUser.id,
          patientName: String(patientName),
          age: Number(age) || 70,
          gender: String(gender || 'Female'),
          mobilityStatus: String(mobilityStatus || 'assisted'),
          medicalNotes: String(medicalNotes || ''),
          locality: String(locality || 'Indiranagar'),
          address: String(address),
          emergencyContactName: String(emergencyContactName),
          emergencyContactPhone: String(emergencyContactPhone),
        })
        .returning();

      if (familyMemberName && familyMemberMobile) {
        await db.insert(familyAccess).values({
          patientId: patient.id,
          ownerUserId: currentUser.id,
          familyMemberName: String(familyMemberName),
          familyMemberMobile: String(familyMemberMobile),
          relationship: String(relationship || 'Family Member'),
        });
      }

      res.json({ patient });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to create patient profile' });
    }
  });

  // Create Booking + Automatic Itemised Invoice + Separate Finance Ledgers
  app.post('/api/v1/bookings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const {
        bookingType,
        serviceId,
        providerId,
        assignedStaffId,
        patientId,
        shiftDurationHours,
        locality,
        address,
        lat,
        lng,
        careInstructions,
        scheduledStart,
        applyCreditDiscount,
        referralCode,
      } = req.body as {
        bookingType: string;
        serviceId?: string;
        providerId?: string;
        assignedStaffId?: string;
        patientId?: string;
        shiftDurationHours?: number;
        locality: string;
        address: string;
        lat?: number;
        lng?: number;
        careInstructions?: string;
        scheduledStart?: string;
        applyCreditDiscount?: boolean;
        referralCode?: string;
      };

      if (!bookingType || !address) {
        return res.status(400).json({ error: 'Booking type and service address are required.' });
      }

      if (typeof referralCode === 'string' && referralCode.trim() && !currentUser.referredByCode) {
        try {
          await registerUserWithReferralCode({
            userId: currentUser.id,
            referralCode: referralCode.trim(),
          });
        } catch (refError: unknown) {
          return res.status(400).json({
            error: refError instanceof Error ? refError.message : 'Invalid referral code provided.',
          });
        }
      }

      let serviceFeePaise = 125000;
      let travelFeePaise = 10000;
      let platformFeePaise = 8000;
      let gstPaise = 0;
      let issuerName = 'Karncare Marketplace & Partner Network';
      let staffCode = 'PARTNER';

      if (assignedStaffId) {
        const [st] = await db.select().from(staffProfiles).where(eq(staffProfiles.id, assignedStaffId)).limit(1);
        if (st) {
          staffCode = st.staffCode;
          if (shiftDurationHours === 24) serviceFeePaise = st.shift24hPaise;
          else if (shiftDurationHours === 12) serviceFeePaise = st.shift12hPaise;
          else if (shiftDurationHours === 10) serviceFeePaise = st.shift10hPaise;
          else if (shiftDurationHours === 8) serviceFeePaise = st.shift8hPaise;
          else serviceFeePaise = st.oneTimeVisitPaise;
        }
      } else if (providerId) {
        const [prov] = await db.select().from(providers).where(eq(providers.id, providerId)).limit(1);
        if (prov) {
          issuerName = `${prov.name} via Karncare`;
          serviceFeePaise = prov.basePricePaise;
          travelFeePaise = prov.travelFeePaise;
          if (prov.providerType === 'pharmacy' || prov.providerType === 'equipment_vendor') {
            gstPaise = Math.round(serviceFeePaise * 0.12);
          }
        }
      } else if (serviceId) {
        const [srv] = await db.select().from(services).where(eq(services.id, serviceId)).limit(1);
        if (srv) {
          serviceFeePaise = srv.basePricePaise;
          travelFeePaise = srv.travelFeePaise;
          platformFeePaise = srv.platformFeePaise;
          gstPaise = Math.round((serviceFeePaise * srv.gstBps) / 10000);
        }
      }

      const discountPaise = applyCreditDiscount ? 25000 : 0;
      const totalPaise = Math.max(0, serviceFeePaise + travelFeePaise + platformFeePaise + gstPaise - discountPaise);
      const is24HourDuty = shiftDurationHours === 24;
      const bookingCode = `KCB-2026-${Math.floor(1000 + Math.random() * 8999)}`;
      const otp = String(Math.floor(100000 + Math.random() * 899999));

      const { newBooking, invoice } = await withTransaction(async (tx) => {
        const [createdBooking] = await tx
          .insert(bookings)
          .values({
            bookingCode,
            customerUserId: currentUser.id,
            patientId: patientId || null,
            serviceId: serviceId || null,
            providerId: providerId || null,
            assignedStaffId: assignedStaffId || null,
            bookingType,
            shiftDurationHours: shiftDurationHours || null,
            is24HourDuty,
            scheduledStart: scheduledStart ? new Date(scheduledStart) : new Date(),
            locality: locality || 'Indiranagar',
            address,
            lat: lat ?? 12.9784,
            lng: lng ?? 77.6408,
            careInstructions: careInstructions || '',
            status: assignedStaffId ? 'active_duty' : 'confirmed',
            serviceFeePaise,
            travelFeePaise,
            platformFeePaise,
            discountPaise,
            gstPaise,
            totalPaise,
            paymentStatus: 'paid',
            customerOtp: otp,
          })
          .returning();

        if (assignedStaffId) {
          await tx.insert(dutySessions).values({
            bookingId: createdBooking.id,
            staffId: assignedStaffId,
            is24HourDuty,
            status: 'active',
            startOtpVerified: false,
            trackingActive: true,
          });
        }

        const invoiceNumber = `INV-KRN-${Math.floor(100000 + Math.random() * 899999)}`;
        const [createdInvoice] = await tx
          .insert(invoices)
          .values({
            invoiceNumber,
            bookingId: createdBooking.id,
            issuerName,
            serviceFeePaise,
            travelFeePaise,
            platformFeePaise,
            discountPaise,
            gstPaise,
            totalPaise,
            paymentStatus: 'paid',
          })
          .returning();

        const staffNetPaise = Math.round(serviceFeePaise * 0.88);
        const agencySharePaise = serviceFeePaise - staffNetPaise;
        await tx.insert(ledgerEntries).values([
          {
            ledgerType: 'customer_payment',
            bookingId: createdBooking.id,
            accountId: currentUser.karncareId,
            direction: 'debit',
            amountPaise: totalPaise,
            description: `Customer payment for ${bookingCode}`,
          },
          {
            ledgerType: 'staff_earnings',
            bookingId: createdBooking.id,
            accountId: staffCode,
            direction: 'credit',
            amountPaise: staffNetPaise,
            description: `Staff payout accrual for ${bookingCode}`,
          },
          {
            ledgerType: 'provider_settlement',
            bookingId: createdBooking.id,
            accountId: 'KCA-100001',
            direction: 'credit',
            amountPaise: agencySharePaise,
            description: `Partner settlement for ${bookingCode}`,
          },
          {
            ledgerType: 'platform_revenue',
            bookingId: createdBooking.id,
            accountId: 'PLATFORM',
            direction: 'credit',
            amountPaise: platformFeePaise,
            description: `Platform fee for ${bookingCode}`,
          },
        ]);

        return { newBooking: createdBooking, invoice: createdInvoice };
      });

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'BOOKING_CREATED',
        entityType: 'booking',
        entityId: bookingCode,
        details: { totalPaise, is24HourDuty, bookingType },
      });

      res.json({ booking: newBooking, invoice });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Booking creation failed' });
    }
  });

  // Staff Attendance Check-In (Requires BOTH Customer OTP + GPS + Geofence)
  app.post('/api/v1/duty/checkin', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { dutySessionId, otpCode, lat, lng } = req.body as {
        dutySessionId: string;
        otpCode: string;
        lat: number;
        lng: number;
      };

      const [session] = await db.select().from(dutySessions).where(eq(dutySessions.id, dutySessionId)).limit(1);
      if (!session) return res.status(404).json({ error: 'Duty session not found.' });

      const [booking] = await db.select().from(bookings).where(eq(bookings.id, session.bookingId)).limit(1);
      if (!booking) return res.status(404).json({ error: 'Booking not found.' });

      if (!otpCode || otpCode.trim() !== booking.customerOtp) {
        return res.status(400).json({ error: 'Invalid Customer OTP. GPS alone cannot verify duty attendance.' });
      }

      const distanceMeters = haversineMeters(booking.lat, booking.lng, lat, lng);
      const geofenceOk = distanceMeters <= 500;
      const suspiciousFlag = distanceMeters > 1500;

      const [updated] = await db
        .update(dutySessions)
        .set({
          startOtpVerified: true,
          startLat: lat,
          startLng: lng,
          geofenceVerified: geofenceOk,
          trackingActive: true,
        })
        .where(eq(dutySessions.id, session.id))
        .returning();

      await createLocationPing({
        dutySessionId: session.id,
        staffId: session.staffId,
        lat,
        lng,
        distanceFromSiteMeters: distanceMeters,
        suspiciousFlag,
      });

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'DUTY_OTP_GPS_CHECKIN',
        entityType: 'duty_session',
        entityId: session.id,
        details: { distanceMeters, geofenceOk, suspiciousFlag },
      });

      res.json({ session: updated, distanceMeters, geofenceOk, suspiciousFlag });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Check-in failed' });
    }
  });

  // Normal Shift End (STRICTLY BLOCKED for 24-Hour Assignments!)
  app.post('/api/v1/duty/end-shift', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { dutySessionId } = req.body as { dutySessionId: string };
      const [session] = await db.select().from(dutySessions).where(eq(dutySessions.id, dutySessionId)).limit(1);
      if (!session) return res.status(404).json({ error: 'Duty session not found.' });

      if (session.is24HourDuty) {
        return res.status(403).json({
          error: '24-Hour Duty Rule: Staff cannot directly end a 24-hour assignment. Request Replacement or use Emergency Safe-Exit if unsafe.',
        });
      }

      const [updated] = await db
        .update(dutySessions)
        .set({ status: 'completed', endedAt: new Date(), trackingActive: false })
        .where(eq(dutySessions.id, session.id))
        .returning();

      await db.update(bookings).set({ status: 'completed' }).where(eq(bookings.id, session.bookingId));

      const referralOutcome = await processReferralOnBookingCompletion(session.bookingId);

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'SHIFT_COMPLETED',
        entityType: 'duty_session',
        entityId: session.id,
        details: { referralOutcome: referralOutcome.outcome },
      });

      res.json({ session: updated, referralOutcome });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to end shift' });
    }
  });

  // Complete Service Booking & Trigger Referral Engine Reward Eligibility
  app.post('/api/v1/bookings/:id/complete', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const [booking] = await db.select().from(bookings).where(eq(bookings.id, req.params.id)).limit(1);
      if (!booking) {
        return res.status(404).json({ error: 'Booking not found.' });
      }

      const isAuthorized =
        booking.customerUserId === currentUser.id ||
        ['staff', 'operations', 'super_admin'].includes(currentUser.role);
      if (!isAuthorized) {
        return res.status(403).json({ error: 'Forbidden: Not authorised to complete this booking.' });
      }

      if (booking.is24HourDuty && !['operations', 'super_admin'].includes(currentUser.role)) {
        return res.status(403).json({
          error: '24-Hour Duty Rule: Only Karncare Operations can complete and close 24-hour duty assignments.',
        });
      }

      const updatedBooking = await withTransaction(async (tx) => {
        const [saved] = await tx
          .update(bookings)
          .set({ status: 'completed' })
          .where(eq(bookings.id, booking.id))
          .returning();

        await tx
          .update(dutySessions)
          .set({ status: 'completed', endedAt: new Date(), trackingActive: false })
          .where(eq(dutySessions.bookingId, booking.id));

        return saved;
      });

      const referralOutcome = await processReferralOnBookingCompletion(booking.id);

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'BOOKING_COMPLETED',
        entityType: 'booking',
        entityId: booking.bookingCode,
        details: { referralOutcome: referralOutcome.outcome, rewardPaise: referralOutcome.rewardPaise ?? 0 },
      });

      res.json({ booking: updatedBooking, referralOutcome });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to complete booking' });
    }
  });

  // Emergency Safe Exit for 24h Staff in Unsafe Environment
  app.post('/api/v1/duty/safe-exit', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { dutySessionId, reason, lat, lng } = req.body as {
        dutySessionId: string;
        reason: string;
        lat?: number;
        lng?: number;
      };

      const [session] = await db.select().from(dutySessions).where(eq(dutySessions.id, dutySessionId)).limit(1);
      if (!session) return res.status(404).json({ error: 'Duty session not found.' });

      const alertCode = `SOS-EXIT-${Math.floor(1000 + Math.random() * 8999)}`;
      const [alert] = await db
        .insert(emergencyAlerts)
        .values({
          alertCode,
          staffId: session.staffId,
          bookingId: session.bookingId,
          emergencyType: 'police_safety',
          lat: lat ?? 12.9784,
          lng: lng ?? 77.6408,
          notes: `SAFE EXIT ESCALATION: ${reason || 'Immediate personal safety concern'}`,
          status: 'active',
        })
        .returning();

      const ticketCode = `REP-URG-${Math.floor(1000 + Math.random() * 8999)}`;
      await db.insert(replacementRequests).values({
        ticketCode,
        bookingId: session.bookingId,
        dutySessionId: session.id,
        requestedByUserId: currentUser.id,
        requestedByRole: 'staff_safe_exit',
        reason: `Urgent safe-exit replacement required: ${reason}`,
        status: 'open',
      });

      await db
        .update(dutySessions)
        .set({ status: 'emergency_exited', endedAt: new Date(), trackingActive: false })
        .where(eq(dutySessions.id, session.id));

      await db.update(bookings).set({ status: 'replacement_pending' }).where(eq(bookings.id, session.bookingId));

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'EMERGENCY_SAFE_EXIT_TRIGGERED',
        entityType: 'duty_session',
        entityId: session.id,
        details: { alertCode, ticketCode },
      });

      res.json({ alert, ticketCode });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Safe exit escalation failed' });
    }
  });

  // Create Replacement Request (Staff or Customer)
  app.post('/api/v1/replacements', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { dutySessionId, reason, requestedByRole } = req.body as {
        dutySessionId: string;
        reason: string;
        requestedByRole: string;
      };

      const [session] = await db.select().from(dutySessions).where(eq(dutySessions.id, dutySessionId)).limit(1);
      if (!session) return res.status(404).json({ error: 'Duty session not found.' });

      const ticketCode = `REP-2026-${Math.floor(1000 + Math.random() * 8999)}`;
      const [ticket] = await db
        .insert(replacementRequests)
        .values({
          ticketCode,
          bookingId: session.bookingId,
          dutySessionId: session.id,
          requestedByUserId: currentUser.id,
          requestedByRole: requestedByRole || currentUser.role,
          reason: reason || 'Shift replacement requested',
          status: 'open',
        })
        .returning();

      await db.update(dutySessions).set({ status: 'replacement_pending' }).where(eq(dutySessions.id, session.id));
      await db.update(bookings).set({ status: 'replacement_pending' }).where(eq(bookings.id, session.bookingId));

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'REPLACEMENT_REQUESTED',
        entityType: 'replacement_request',
        entityId: ticketCode,
        details: { reason },
      });

      res.json({ ticket });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Replacement request failed' });
    }
  });

  // Progress 24h Replacement Workflow (Propose Staff -> Customer Approve -> Staff Accept -> Handover -> Ops Close)
  app.patch('/api/v1/replacements/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { id } = req.params;
      const { action, proposedStaffId } = req.body as { action: string; proposedStaffId?: string };

      const [ticket] = await db.select().from(replacementRequests).where(eq(replacementRequests.id, id)).limit(1);
      if (!ticket) return res.status(404).json({ error: 'Replacement ticket not found.' });

      if (action === 'propose_staff' && proposedStaffId) {
        const [updated] = await db
          .update(replacementRequests)
          .set({ proposedStaffId, status: 'staff_proposed' })
          .where(eq(replacementRequests.id, id))
          .returning();
        await recordAuditLog({
          actorUserId: currentUser.id,
          actorKarncareId: currentUser.karncareId,
          action: 'REPLACEMENT_STAFF_PROPOSED',
          entityType: 'replacement_request',
          entityId: ticket.ticketCode,
          details: { proposedStaffId },
        });
        return res.json({ ticket: updated });
      }

      if (action === 'customer_approve') {
        const [updated] = await db
          .update(replacementRequests)
          .set({ customerApproved: true, status: 'customer_approved' })
          .where(eq(replacementRequests.id, id))
          .returning();
        await recordAuditLog({
          actorUserId: currentUser.id,
          actorKarncareId: currentUser.karncareId,
          action: 'REPLACEMENT_CUSTOMER_APPROVED',
          entityType: 'replacement_request',
          entityId: ticket.ticketCode,
        });
        return res.json({ ticket: updated });
      }

      if (action === 'staff_accept_handover') {
        const [updated] = await db
          .update(replacementRequests)
          .set({ replacementStaffAccepted: true, handoverCompleted: true, status: 'handover_pending' })
          .where(eq(replacementRequests.id, id))
          .returning();
        await db
          .update(dutySessions)
          .set({
            handoverConfirmedByCustomer: true,
            handoverChecklist: { vitalsLogged: true, medicationsHanded: true, equipmentChecked: true, patientSafe: true },
          })
          .where(eq(dutySessions.id, ticket.dutySessionId));
        return res.json({ ticket: updated });
      }

      if (action === 'ops_close') {
        if (!['operations', 'super_admin'].includes(currentUser.role)) {
          return res.status(403).json({
            error: 'Only authorised Karncare Operations personnel can officially close a 24-hour assignment.',
          });
        }
        const updated = await withTransaction(async (tx) => {
          const [closedTicket] = await tx
            .update(replacementRequests)
            .set({
              opsClosedByUserId: currentUser.id,
              status: 'closed',
              closedAt: new Date(),
            })
            .where(eq(replacementRequests.id, id))
            .returning();

          await tx
            .update(dutySessions)
            .set({
              status: 'closed_by_ops',
              endedAt: new Date(),
              trackingActive: false,
              closedByOpsUserId: currentUser.id,
            })
            .where(eq(dutySessions.id, ticket.dutySessionId));

          if (ticket.proposedStaffId) {
            await tx
              .update(bookings)
              .set({ assignedStaffId: ticket.proposedStaffId, status: 'active_duty' })
              .where(eq(bookings.id, ticket.bookingId));

            await tx.insert(dutySessions).values({
              bookingId: ticket.bookingId,
              staffId: ticket.proposedStaffId,
              is24HourDuty: true,
              status: 'active',
              startOtpVerified: true,
              geofenceVerified: true,
              trackingActive: true,
            });
          } else {
            await tx
              .update(bookings)
              .set({ status: 'completed' })
              .where(eq(bookings.id, ticket.bookingId));
          }

          return closedTicket;
        });

        let referralOutcome = null;
        if (!ticket.proposedStaffId) {
          referralOutcome = await processReferralOnBookingCompletion(ticket.bookingId);
        }

        await recordAuditLog({
          actorUserId: currentUser.id,
          actorKarncareId: currentUser.karncareId,
          action: ticket.proposedStaffId
            ? 'OPS_CLOSED_24H_DUTY_AND_ACTIVATED_REPLACEMENT'
            : 'OPS_CLOSED_24H_DUTY_COMPLETED',
          entityType: 'replacement_request',
          entityId: ticket.ticketCode,
          details: referralOutcome ? { referralOutcome: referralOutcome.outcome } : {},
        });
        return res.json({ ticket: updated, referralOutcome });
      }

      res.status(400).json({ error: 'Unsupported replacement action.' });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update replacement workflow' });
    }
  });

  // Staff Emergency SOS
  app.post('/api/v1/sos', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { staffId, bookingId, emergencyType, lat, lng, notes } = req.body as {
        staffId?: string;
        bookingId?: string;
        emergencyType: string;
        lat?: number;
        lng?: number;
        notes?: string;
      };

      let resolvedStaffId = staffId;
      if (!resolvedStaffId) {
        const [firstStaff] = await db.select().from(staffProfiles).limit(1);
        resolvedStaffId = firstStaff?.id;
      }
      if (!resolvedStaffId) return res.status(400).json({ error: 'Staff profile required for SOS.' });

      const alertCode = `SOS-${Math.floor(10000 + Math.random() * 89999)}`;
      const [alert] = await db
        .insert(emergencyAlerts)
        .values({
          alertCode,
          staffId: resolvedStaffId,
          bookingId: bookingId || null,
          emergencyType: emergencyType || 'general_sos',
          lat: lat ?? 12.9784,
          lng: lng ?? 77.6408,
          notes: notes || 'Triggered via Staff SOS console',
          status: 'active',
        })
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'STAFF_SOS_TRIGGERED',
        entityType: 'emergency_alert',
        entityId: alertCode,
        details: { emergencyType, lat: alert.lat, lng: alert.lng },
      });

      res.json({ alert });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'SOS alert failed' });
    }
  });

  app.patch('/api/v1/sos/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { id } = req.params;
      const { status, controlRoomNotes } = req.body as { status: string; controlRoomNotes?: string };
      const [updated] = await db
        .update(emergencyAlerts)
        .set({
          status: status || 'acknowledged',
          controlRoomNotes: controlRoomNotes || '',
          resolvedAt: status === 'resolved' ? new Date() : null,
        })
        .where(eq(emergencyAlerts.id, id))
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'SOS_CONTROL_ROOM_UPDATE',
        entityType: 'emergency_alert',
        entityId: updated.alertCode,
        details: { status },
      });
      res.json({ alert: updated });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'SOS update failed' });
    }
  });

  // Staff SOS Incident Reports (Detailed Incident Capture -> incident_reports table)
  app.post('/api/v1/incident-reports', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['staff', 'operations', 'super_admin'].includes(currentUser.role)) {
        return res.status(403).json({
          error: 'Switch to Staff, Operations, or Super Admin role to submit an SOS Incident Report.',
        });
      }

      const {
        staffId,
        bookingId,
        dutySessionId,
        incidentType,
        severity,
        incidentTime,
        lat,
        lng,
        gpsAccuracyMeters,
        locationSummary,
        description,
        immediateActionTaken,
        triggerSosAlert,
      } = req.body as {
        staffId?: string;
        bookingId?: string;
        dutySessionId?: string;
        incidentType?: string;
        severity?: string;
        incidentTime?: string;
        lat?: number;
        lng?: number;
        gpsAccuracyMeters?: number | null;
        locationSummary?: string;
        description?: string;
        immediateActionTaken?: string;
        triggerSosAlert?: boolean;
      };

      const allowedTypes = [
        'ambulance_medical',
        'police_safety',
        'general_sos',
        'patient_fall_clinical',
        'harassment_unsafe_site',
        'medication_equipment_failure',
      ];
      const allowedSeverities = ['critical', 'high', 'moderate'];

      if (!incidentType || !allowedTypes.includes(incidentType)) {
        return res.status(400).json({ error: 'Valid incident type is required.' });
      }
      if (!description || !description.trim()) {
        return res.status(400).json({ error: 'Incident description is required.' });
      }

      const parsedTime = incidentTime ? new Date(incidentTime) : new Date();
      if (Number.isNaN(parsedTime.getTime())) {
        return res.status(400).json({ error: 'Invalid incident timestamp provided.' });
      }

      const numericLat = Number(lat);
      const numericLng = Number(lng);
      if (
        !Number.isFinite(numericLat) ||
        !Number.isFinite(numericLng) ||
        numericLat < -90 ||
        numericLat > 90 ||
        numericLng < -180 ||
        numericLng > 180
      ) {
        return res.status(400).json({ error: 'Valid GPS latitude and longitude coordinates are required.' });
      }

      let resolvedStaffId = staffId;
      if (resolvedStaffId) {
        const [foundStaff] = await db
          .select({ id: staffProfiles.id })
          .from(staffProfiles)
          .where(eq(staffProfiles.id, resolvedStaffId))
          .limit(1);
        resolvedStaffId = foundStaff?.id;
      }
      if (!resolvedStaffId) {
        const [ownStaff] = await db
          .select({ id: staffProfiles.id })
          .from(staffProfiles)
          .where(eq(staffProfiles.userId, currentUser.id))
          .limit(1);
        resolvedStaffId = ownStaff?.id;
      }
      if (!resolvedStaffId) {
        const [firstStaff] = await db.select({ id: staffProfiles.id }).from(staffProfiles).limit(1);
        resolvedStaffId = firstStaff?.id;
      }
      if (!resolvedStaffId) {
        return res.status(400).json({ error: 'Staff profile required to file an incident report.' });
      }

      const resolvedSeverity = severity && allowedSeverities.includes(severity) ? severity : 'critical';
      const reportCode = `INC-2026-${Math.floor(10000 + Math.random() * 89999)}`;

      const { report, alert } = await withTransaction(async (tx) => {
        let linkedAlert = null;
        if (triggerSosAlert !== false) {
          const alertEmergencyType =
            incidentType === 'police_safety' || incidentType === 'harassment_unsafe_site'
              ? 'police_safety'
              : incidentType === 'ambulance_medical' || incidentType === 'patient_fall_clinical'
              ? 'ambulance_medical'
              : 'general_sos';
          const alertCode = `SOS-${Math.floor(10000 + Math.random() * 89999)}`;
          const [createdAlert] = await tx
            .insert(emergencyAlerts)
            .values({
              alertCode,
              staffId: resolvedStaffId!,
              bookingId: bookingId || null,
              emergencyType: alertEmergencyType,
              lat: numericLat,
              lng: numericLng,
              notes: `[${reportCode}] ${description.trim().slice(0, 240)}`,
              status: 'active',
            })
            .returning();
          linkedAlert = createdAlert;
        }

        const [createdReport] = await tx
          .insert(incidentReports)
          .values({
            reportCode,
            staffId: resolvedStaffId!,
            reportedByUserId: currentUser.id,
            bookingId: bookingId || null,
            dutySessionId: dutySessionId || null,
            emergencyAlertId: linkedAlert?.id ?? null,
            incidentType,
            severity: resolvedSeverity,
            incidentTime: parsedTime,
            lat: numericLat,
            lng: numericLng,
            gpsAccuracyMeters:
              typeof gpsAccuracyMeters === 'number' && Number.isFinite(gpsAccuracyMeters)
                ? Math.round(gpsAccuracyMeters)
                : null,
            locationSummary: typeof locationSummary === 'string' ? locationSummary.trim() : '',
            description: description.trim(),
            immediateActionTaken:
              typeof immediateActionTaken === 'string' ? immediateActionTaken.trim() : '',
            status: 'submitted',
          })
          .returning();

        return { report: createdReport, alert: linkedAlert };
      });

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'SOS_INCIDENT_REPORT_SUBMITTED',
        entityType: 'incident_report',
        entityId: report.reportCode,
        details: {
          incidentType,
          severity: resolvedSeverity,
          incidentTime: parsedTime.toISOString(),
          lat: numericLat,
          lng: numericLng,
          emergencyAlertId: alert?.id ?? null,
        },
      });

      res.json({ incidentReport: report, emergencyAlert: alert });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save SOS incident report' });
    }
  });

  // Public Geo-Located Emergency Responders Directory (No PII exposed)
  app.get('/api/v1/emergency/nearby', async (req, res) => {
    try {
      const rawLat = req.query.lat !== undefined ? Number(req.query.lat) : 12.9784;
      const rawLng = req.query.lng !== undefined ? Number(req.query.lng) : 77.6408;

      if (!Number.isFinite(rawLat) || rawLat < -90 || rawLat > 90 || !Number.isFinite(rawLng) || rawLng < -180 || rawLng > 180) {
        return res.status(400).json({ error: 'Valid latitude (-90..90) and longitude (-180..180) are required.' });
      }

      const { ambulances, responders } = await findNearbyEmergencyResponders(rawLat, rawLng);
      res.json({
        lat: rawLat,
        lng: rawLng,
        ambulances: ambulances.map(({ providerId: _id, ...pub }) => pub),
        responders: responders.map(({ providerId: _id, ...pub }) => pub),
        helplines: {
          ambulance: '108',
          nationalEmergency: '112',
        },
      });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to locate nearby emergency responders',
      });
    }
  });

  // Utility-Bar Emergency SOS Dispatch (Instant Ambulance Dispatch or Nearby Responder Alert)
  app.post('/api/v1/emergency/dispatch', optionalAuth, async (req: AuthRequest, res) => {
    try {
      const rateKey = req.ip || req.headers['x-forwarded-for']?.toString() || 'unknown';
      if (!checkEmergencyRateLimit(rateKey)) {
        return res.status(429).json({
          error: 'Too many SOS dispatch requests in one minute. For immediate assistance call 108 or 112.',
        });
      }

      const {
        dispatchMode,
        emergencyCategory,
        serviceArea,
        lat,
        lng,
        gpsAccuracyMeters,
        locationSource,
        callerPhone,
        notes,
      } = req.body as {
        dispatchMode?: string;
        emergencyCategory?: string;
        serviceArea?: string;
        lat?: number;
        lng?: number;
        gpsAccuracyMeters?: number | null;
        locationSource?: string;
        callerPhone?: string;
        notes?: string;
      };

      if (!dispatchMode || !['ambulance_dispatch', 'nearby_responders'].includes(dispatchMode)) {
        return res.status(400).json({
          error: "Invalid dispatchMode. Expected 'ambulance_dispatch' or 'nearby_responders'.",
        });
      }

      const allowedCategories = [
        'medical_ambulance',
        'cardiac_respiratory',
        'trauma_fall',
        'home_patient_escalation',
      ];
      const normalizedCategory =
        emergencyCategory && allowedCategories.includes(emergencyCategory)
          ? emergencyCategory
          : 'medical_ambulance';

      const numericLat = Number(lat);
      const numericLng = Number(lng);
      if (
        !Number.isFinite(numericLat) ||
        numericLat < -90 ||
        numericLat > 90 ||
        !Number.isFinite(numericLng) ||
        numericLng < -180 ||
        numericLng > 180
      ) {
        return res.status(400).json({ error: 'Valid geo-location coordinates (lat, lng) are required.' });
      }

      const allowedSources = ['browser_gps', 'manual_hub', 'fallback_hub'];
      const normalizedSource =
        locationSource && allowedSources.includes(locationSource) ? locationSource : 'browser_gps';
      const cleanedServiceArea = String(serviceArea || 'Bengaluru Service Hub').trim().slice(0, 120);
      const cleanedPhone = String(callerPhone || '').trim().slice(0, 30);
      const cleanedNotes = String(notes || '').trim().slice(0, 400);
      const accuracyVal =
        typeof gpsAccuracyMeters === 'number' && Number.isFinite(gpsAccuracyMeters) && gpsAccuracyMeters >= 0
          ? Math.round(gpsAccuracyMeters)
          : null;

      let currentUser = null;
      if (req.user?.uid) {
        currentUser = await getOrCreateUser(req.user.uid, req.user.email || '');
      }

      const { ambulances, responders } = await findNearbyEmergencyResponders(numericLat, numericLng);
      const primaryAmbulance = ambulances[0] || null;
      const notifiedList = (
        dispatchMode === 'ambulance_dispatch'
          ? [...(primaryAmbulance ? [primaryAmbulance] : []), ...responders.slice(0, 3)]
          : responders.slice(0, 5)
      ).map((r) => ({
        code: r.code,
        name: r.name,
        responderType: r.responderType,
        locality: r.locality,
        distanceKm: r.distanceKm,
        etaMinutes: r.etaMinutes,
      }));

      const primaryTarget =
        dispatchMode === 'ambulance_dispatch' ? primaryAmbulance || responders[0] : responders[0] || primaryAmbulance;

      const dispatchCode = `SOS-DSP-${Math.floor(10000 + Math.random() * 89999)}`;
      const [dispatch] = await db
        .insert(emergencyDispatches)
        .values({
          dispatchCode,
          triggeredByUserId: currentUser?.id ?? null,
          triggeredByKarncareId: currentUser?.karncareId ?? 'GUEST-SOS',
          dispatchMode,
          emergencyCategory: normalizedCategory,
          serviceArea: cleanedServiceArea,
          lat: numericLat,
          lng: numericLng,
          gpsAccuracyMeters: accuracyVal,
          locationSource: normalizedSource,
          callerPhone: cleanedPhone,
          notes:
            cleanedNotes ||
            (dispatchMode === 'ambulance_dispatch'
              ? `Instant Ambulance SOS triggered from utility bar (${cleanedServiceArea})`
              : `Nearby Emergency Responder alert triggered from utility bar (${cleanedServiceArea})`),
          assignedProviderId: primaryTarget?.providerId ?? null,
          assignedProviderCode: primaryTarget?.code ?? '',
          assignedProviderName: primaryTarget?.name ?? 'Bengaluru 108 Emergency Coordination',
          nearestDistanceKm: primaryTarget?.distanceKm ?? null,
          estimatedEtaMinutes: primaryTarget?.etaMinutes ?? 8,
          notifiedResponders: notifiedList,
          status: 'dispatched',
        })
        .returning();

      // Notify Control Room Ops / Admin users
      const opsAdmins = await db
        .select({ id: users.id })
        .from(users)
        .where(inArray(users.role, ['operations', 'super_admin']))
        .limit(5);

      if (opsAdmins.length > 0) {
        await db.insert(notifications).values(
          opsAdmins.map((u) => ({
            userId: u.id,
            title:
              dispatchMode === 'ambulance_dispatch'
                ? `URGENT Ambulance SOS ${dispatchCode}`
                : `Nearby Responder SOS ${dispatchCode}`,
            message: `${cleanedServiceArea} (${numericLat.toFixed(4)}, ${numericLng.toFixed(4)}) · Assigned: ${
              dispatch.assignedProviderName
            } (~${dispatch.estimatedEtaMinutes ?? 8} min ETA).`,
            category: 'emergency_sos',
          }))
        );
      }

      await recordAuditLog({
        actorUserId: currentUser?.id ?? null,
        actorKarncareId: currentUser?.karncareId ?? 'GUEST-SOS',
        action: 'EMERGENCY_SOS_DISPATCHED',
        entityType: 'emergency_dispatch',
        entityId: dispatch.dispatchCode,
        details: {
          dispatchMode,
          emergencyCategory: normalizedCategory,
          serviceArea: cleanedServiceArea,
          lat: numericLat,
          lng: numericLng,
          assignedProviderCode: dispatch.assignedProviderCode,
          notifiedCount: notifiedList.length,
        },
      });

      res.status(201).json({
        dispatch: {
          id: dispatch.id,
          dispatchCode: dispatch.dispatchCode,
          dispatchMode: dispatch.dispatchMode,
          emergencyCategory: dispatch.emergencyCategory,
          serviceArea: dispatch.serviceArea,
          lat: dispatch.lat,
          lng: dispatch.lng,
          assignedProviderCode: dispatch.assignedProviderCode,
          assignedProviderName: dispatch.assignedProviderName,
          nearestDistanceKm: dispatch.nearestDistanceKm,
          estimatedEtaMinutes: dispatch.estimatedEtaMinutes,
          notifiedResponders: dispatch.notifiedResponders,
          status: dispatch.status,
          createdAt: dispatch.createdAt,
        },
        helplines: {
          ambulance: '108',
          nationalEmergency: '112',
        },
      });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Emergency SOS dispatch failed',
      });
    }
  });

  // Operations / Super Admin: Update Emergency Dispatch Status
  app.patch('/api/v1/admin/emergency-dispatches/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'ADMIN_EMERGENCY_DISPATCH_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can update emergency dispatches.',
        });
      }

      const { status, controlRoomNotes } = req.body as {
        status?: string;
        controlRoomNotes?: string;
      };
      if (!status || !['en_route', 'arrived', 'resolved', 'cancelled'].includes(status)) {
        return res.status(400).json({
          error: "Invalid dispatch status. Expected 'en_route', 'arrived', 'resolved', or 'cancelled'.",
        });
      }

      const [existing] = await db
        .select()
        .from(emergencyDispatches)
        .where(eq(emergencyDispatches.id, req.params.id))
        .limit(1);
      if (!existing) {
        return res.status(404).json({ error: 'Emergency dispatch not found.' });
      }

      const [updated] = await db
        .update(emergencyDispatches)
        .set({
          status,
          controlRoomNotes: String(controlRoomNotes || '').trim().slice(0, 400),
          resolvedByUserId: status === 'resolved' || status === 'cancelled' ? currentUser.id : existing.resolvedByUserId,
          resolvedAt: status === 'resolved' || status === 'cancelled' ? new Date() : existing.resolvedAt,
        })
        .where(eq(emergencyDispatches.id, existing.id))
        .returning();

      res.locals.auditAction = 'ADMIN_EMERGENCY_DISPATCH_UPDATED';
      res.locals.auditEntityType = 'emergency_dispatch';
      res.locals.auditEntityId = updated.dispatchCode;
      res.json({ dispatch: updated });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to update emergency dispatch',
      });
    }
  });

  // Complaints & Due-Process Escalation
  app.post('/api/v1/complaints', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { bookingId, accusedStaffId, category, severity, description } = req.body;
      const complaintCode = `CMP-2026-${Math.floor(1000 + Math.random() * 8999)}`;
      const [complaint] = await db
        .insert(complaints)
        .values({
          complaintCode,
          bookingId: bookingId || null,
          reporterUserId: currentUser.id,
          accusedStaffId: accusedStaffId || null,
          category: String(category || 'Service Quality'),
          severity: String(severity || 'standard'),
          description: String(description || ''),
          workflowStep: 'alert_sent',
        })
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'COMPLAINT_LOGGED',
        entityType: 'complaint',
        entityId: complaintCode,
        details: { severity },
      });

      res.json({ complaint });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to file complaint' });
    }
  });

  app.patch('/api/v1/complaints/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { id } = req.params;
      const { workflowStep, staffResponse, decisionAction } = req.body as {
        workflowStep?: string;
        staffResponse?: string;
        decisionAction?: string;
      };

      const [existing] = await db.select().from(complaints).where(eq(complaints.id, id)).limit(1);
      if (!existing) return res.status(404).json({ error: 'Complaint not found.' });

      const [updated] = await db
        .update(complaints)
        .set({
          workflowStep: workflowStep || existing.workflowStep,
          staffResponse: staffResponse !== undefined ? staffResponse : existing.staffResponse,
          decisionAction: decisionAction || existing.decisionAction,
        })
        .where(eq(complaints.id, id))
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'COMPLAINT_DUE_PROCESS_UPDATED',
        entityType: 'complaint',
        entityId: updated.complaintCode,
        details: { workflowStep: updated.workflowStep, decisionAction: updated.decisionAction },
      });
      res.json({ complaint: updated });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Complaint update failed' });
    }
  });

  // Reviews (Post-Completion Verified Feedback on Staff Members & Services)
  app.post('/api/v1/reviews', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const {
        bookingId,
        rating,
        staffRating,
        serviceRating,
        punctualityRating,
        reviewTags,
        comment,
      } = req.body as {
        bookingId?: string;
        rating?: number;
        staffRating?: number | null;
        serviceRating?: number;
        punctualityRating?: number;
        reviewTags?: string[];
        comment?: string;
      };

      if (!bookingId || typeof bookingId !== 'string') {
        return res.status(400).json({ error: 'Valid bookingId is required to submit a review.' });
      }

      const [booking] = await db
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1);

      if (!booking) {
        return res.status(404).json({ error: 'Booking not found.' });
      }

      if (booking.status !== 'completed') {
        return res.status(400).json({
          error: `Reviews can only be submitted after the service is marked as completed (current status: ${booking.status}).`,
        });
      }

      const isAdminOrOps = ['operations', 'super_admin'].includes(currentUser.role);
      let isAuthorizedFamily = false;
      if (booking.patientId && booking.customerUserId !== currentUser.id && !isAdminOrOps) {
        const famRows = await db
          .select()
          .from(familyAccess)
          .where(
            and(
              eq(familyAccess.patientId, booking.patientId),
              eq(familyAccess.ownerUserId, currentUser.id)
            )
          )
          .limit(1);
        isAuthorizedFamily = famRows.length > 0;
      }

      if (booking.customerUserId !== currentUser.id && !isAuthorizedFamily && !isAdminOrOps) {
        return res.status(403).json({
          error: 'Forbidden: Only the customer, authorised family member, or Operations can review this completed booking.',
        });
      }

      const [existingReview] = await db
        .select({ id: reviews.id })
        .from(reviews)
        .where(and(eq(reviews.bookingId, booking.id), eq(reviews.authorUserId, currentUser.id)))
        .limit(1);

      if (existingReview) {
        return res.status(409).json({
          error: 'You have already submitted a verified review and rating for this completed service.',
        });
      }

      const clampRating = (val: unknown, fallback = 5) => {
        const num = Number(val);
        if (!Number.isFinite(num)) return fallback;
        return Math.min(5, Math.max(1, Math.round(num)));
      };

      const validServiceRating = clampRating(serviceRating ?? rating, 5);
      const validPunctualityRating = clampRating(punctualityRating ?? rating, 5);
      const validStaffRating = booking.assignedStaffId
        ? clampRating(staffRating ?? rating, 5)
        : staffRating !== undefined && staffRating !== null
          ? clampRating(staffRating, 5)
          : null;

      const computedOverall = rating !== undefined
        ? clampRating(rating, 5)
        : Math.round(
            ((validStaffRating ?? validServiceRating) + validServiceRating + validPunctualityRating) / 3
          );

      const allowedTags = new Set([
        'Punctual Arrival',
        'Sterile Hygiene',
        'Compassionate Care',
        'Clear Communication',
        'Vitals Tracked Accurately',
        'Smooth Equipment Setup',
      ]);
      const cleanedTags = Array.isArray(reviewTags)
        ? reviewTags
            .map((t) => String(t).trim())
            .filter((t) => allowedTags.has(t))
            .slice(0, 6)
        : [];
      const cleanedComment = String(comment || '').trim().slice(0, 800);

      const rev = await withTransaction(async (tx) => {
        const [inserted] = await tx
          .insert(reviews)
          .values({
            bookingId: booking.id,
            authorUserId: currentUser.id,
            staffId: booking.assignedStaffId ?? null,
            providerId: booking.providerId ?? null,
            serviceId: booking.serviceId ?? null,
            rating: computedOverall,
            staffRating: validStaffRating,
            serviceRating: validServiceRating,
            punctualityRating: validPunctualityRating,
            reviewTags: cleanedTags,
            comment: cleanedComment,
            isVerifiedCompleted: true,
          })
          .returning();

        if (booking.assignedStaffId && validStaffRating !== null) {
          const [staffRow] = await tx
            .select()
            .from(staffProfiles)
            .where(eq(staffProfiles.id, booking.assignedStaffId))
            .limit(1);
          if (staffRow) {
            const newCount = staffRow.ratingCount + 1;
            const newAvg = Math.round(
              (staffRow.ratingAvg * staffRow.ratingCount + validStaffRating * 100) / newCount
            );
            await tx
              .update(staffProfiles)
              .set({ ratingAvg: newAvg, ratingCount: newCount })
              .where(eq(staffProfiles.id, staffRow.id));
          }
        }

        if (booking.providerId) {
          const [provRow] = await tx
            .select()
            .from(providers)
            .where(eq(providers.id, booking.providerId))
            .limit(1);
          if (provRow) {
            const newCount = provRow.ratingCount + 1;
            const newAvg = Math.round(
              (provRow.ratingAvg * provRow.ratingCount + validServiceRating * 100) / newCount
            );
            await tx
              .update(providers)
              .set({ ratingAvg: newAvg, ratingCount: newCount })
              .where(eq(providers.id, provRow.id));
          }
        }

        return inserted;
      });

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'VERIFIED_REVIEW_SUBMITTED',
        entityType: 'review',
        entityId: booking.bookingCode,
        details: {
          bookingId: booking.id,
          staffId: booking.assignedStaffId,
          serviceId: booking.serviceId,
          rating: rev.rating,
          staffRating: rev.staffRating,
          serviceRating: rev.serviceRating,
          punctualityRating: rev.punctualityRating,
        },
      });

      res.status(201).json({ review: rev });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to submit review' });
    }
  });

  // Health Insurance Policy Linking & Digital Claims
  app.post('/api/v1/insurance/policies', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const {
        insurerName,
        planName,
        policyNumber,
        memberId,
        tpaName,
        patientId,
        coverageLimitPaise,
        coveredCategories,
        validFrom,
        validUntil,
      } = req.body as {
        insurerName?: string;
        planName?: string;
        policyNumber?: string;
        memberId?: string;
        tpaName?: string;
        patientId?: string | null;
        coverageLimitPaise?: number;
        coveredCategories?: string[];
        validFrom?: string;
        validUntil?: string;
      };

      const cleanedInsurer = String(insurerName || '').trim().slice(0, 120);
      const cleanedPlan = String(planName || '').trim().slice(0, 120);
      const cleanedPolicyNum = String(policyNumber || '').trim().toUpperCase().slice(0, 60);
      const cleanedMemberId = String(memberId || '').trim().toUpperCase().slice(0, 60);
      const cleanedTpa = String(tpaName || 'Medi Assist TPA').trim().slice(0, 100) || 'Medi Assist TPA';

      if (!cleanedInsurer || !cleanedPlan || cleanedPolicyNum.length < 4) {
        return res.status(400).json({
          error: 'Insurer name, plan name, and a valid policy number (min 4 characters) are required.',
        });
      }

      const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
      const cleanedValidFrom = String(validFrom || '').trim();
      const cleanedValidUntil = String(validUntil || '').trim();
      if (!isoDateRegex.test(cleanedValidFrom) || !isoDateRegex.test(cleanedValidUntil)) {
        return res.status(400).json({ error: 'Valid policy start and expiry dates (YYYY-MM-DD) are required.' });
      }
      if (cleanedValidUntil < cleanedValidFrom) {
        return res.status(400).json({ error: 'Policy expiry date must be on or after the policy start date.' });
      }

      const limitVal = Math.round(Number(coverageLimitPaise));
      if (!Number.isFinite(limitVal) || limitVal < 2500000 || limitVal > 500000000) {
        return res.status(400).json({
          error: 'Annual coverage limit must be between ₹25,000 and ₹50,00,000.',
        });
      }

      const allowedCategories = new Set([
        'shift_care',
        'one_time_visit',
        'package',
        'equipment_rental',
        'ambulance',
        'pharmacy_order',
      ]);
      const cleanedCategories = Array.isArray(coveredCategories)
        ? Array.from(
            new Set(
              coveredCategories
                .map((c) => String(c).trim())
                .filter((c) => allowedCategories.has(c))
            )
          )
        : [];

      if (cleanedCategories.length === 0) {
        return res.status(400).json({ error: 'Select at least one covered healthcare service category.' });
      }

      let resolvedPatientId: string | null = null;
      if (patientId && typeof patientId === 'string') {
        const [patient] = await db
          .select()
          .from(patientProfiles)
          .where(eq(patientProfiles.id, patientId))
          .limit(1);
        if (!patient) {
          return res.status(404).json({ error: 'Selected patient profile not found.' });
        }
        const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);
        let isFamily = false;
        if (patient.customerUserId !== currentUser.id && !isOpsOrAdmin) {
          const fam = await db
            .select()
            .from(familyAccess)
            .where(and(eq(familyAccess.patientId, patient.id), eq(familyAccess.ownerUserId, currentUser.id)))
            .limit(1);
          isFamily = fam.length > 0;
        }
        if (patient.customerUserId !== currentUser.id && !isFamily && !isOpsOrAdmin) {
          return res.status(403).json({ error: 'Forbidden: Cannot link policy to another customer patient profile.' });
        }
        resolvedPatientId = patient.id;
      }

      const [existingDuplicate] = await db
        .select({ id: insurancePolicies.id })
        .from(insurancePolicies)
        .where(
          and(
            eq(insurancePolicies.customerUserId, currentUser.id),
            eq(insurancePolicies.policyNumber, cleanedPolicyNum)
          )
        )
        .limit(1);

      if (existingDuplicate) {
        return res.status(409).json({
          error: `Policy number ${cleanedPolicyNum} is already linked to your Karncare account.`,
        });
      }

      const todayStr = new Date().toISOString().slice(0, 10);
      const verificationStatus = cleanedValidUntil < todayStr ? 'expired' : 'verified';
      const policyCode = `POL-2026-${Math.floor(1000 + Math.random() * 8999)}`;

      const [policy] = await db
        .insert(insurancePolicies)
        .values({
          policyCode,
          customerUserId: currentUser.id,
          patientId: resolvedPatientId,
          insurerName: cleanedInsurer,
          planName: cleanedPlan,
          policyNumber: cleanedPolicyNum,
          memberId: cleanedMemberId,
          tpaName: cleanedTpa,
          coverageLimitPaise: limitVal,
          remainingLimitPaise: limitVal,
          coveredCategories: cleanedCategories,
          validFrom: cleanedValidFrom,
          validUntil: cleanedValidUntil,
          verificationStatus,
        })
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'INSURANCE_POLICY_LINKED',
        entityType: 'insurance_policy',
        entityId: policy.policyCode,
        details: {
          insurerName: policy.insurerName,
          tpaName: policy.tpaName,
          coverageLimitPaise: policy.coverageLimitPaise,
          coveredCategories: policy.coveredCategories,
          verificationStatus: policy.verificationStatus,
        },
      });

      res.status(201).json({ policy });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to link insurance policy' });
    }
  });

  app.post('/api/v1/insurance/claims', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const {
        policyId,
        bookingId,
        claimType,
        diagnosisOrCareSummary,
        claimedAmountPaise,
      } = req.body as {
        policyId?: string;
        bookingId?: string;
        claimType?: string;
        diagnosisOrCareSummary?: string;
        claimedAmountPaise?: number;
      };

      if (!policyId || !bookingId) {
        return res.status(400).json({ error: 'Select both a linked insurance policy and a completed care session.' });
      }

      const [policy] = await db
        .select()
        .from(insurancePolicies)
        .where(eq(insurancePolicies.id, policyId))
        .limit(1);
      if (!policy) {
        return res.status(404).json({ error: 'Insurance policy not found.' });
      }

      const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);
      if (policy.customerUserId !== currentUser.id && !isOpsOrAdmin) {
        return res.status(403).json({
          error: 'Forbidden: You can only file digital claims under your own linked insurance policies.',
        });
      }

      const todayStr = new Date().toISOString().slice(0, 10);
      if (policy.verificationStatus === 'expired' || policy.validUntil < todayStr) {
        return res.status(400).json({
          error: 'Selected insurance policy has expired. Link an active policy to initiate a claim.',
        });
      }

      const [booking] = await db
        .select()
        .from(bookings)
        .where(eq(bookings.id, bookingId))
        .limit(1);
      if (!booking) {
        return res.status(404).json({ error: 'Care booking not found.' });
      }

      let isAuthorizedFamily = false;
      if (booking.patientId && booking.customerUserId !== currentUser.id && !isOpsOrAdmin) {
        const fam = await db
          .select()
          .from(familyAccess)
          .where(and(eq(familyAccess.patientId, booking.patientId), eq(familyAccess.ownerUserId, currentUser.id)))
          .limit(1);
        isAuthorizedFamily = fam.length > 0;
      }

      if (booking.customerUserId !== currentUser.id && !isAuthorizedFamily && !isOpsOrAdmin) {
        return res.status(403).json({
          error: 'Forbidden: You can only submit claims for care bookings linked to your account or family profile.',
        });
      }

      if (booking.status !== 'completed') {
        return res.status(400).json({
          error: `Digital claims can only be initiated for completed care sessions (current status: ${booking.status}).`,
        });
      }

      if (!Array.isArray(policy.coveredCategories) || !policy.coveredCategories.includes(booking.bookingType)) {
        return res.status(400).json({
          error: `Selected policy does not cover "${booking.bookingType.replace(/_/g, ' ')}" services.`,
        });
      }

      const allowedClaimTypes = new Set([
        'domiciliary_nursing',
        'post_hospitalization',
        'cashless_reimbursement',
        'medical_equipment',
        'emergency_transport',
      ]);
      const normalizedClaimType =
        claimType && allowedClaimTypes.has(claimType) ? claimType : 'domiciliary_nursing';

      const summary = String(diagnosisOrCareSummary || '').trim().slice(0, 500);
      if (summary.length < 5) {
        return res.status(400).json({
          error: 'Provide a clinical reason or care summary (at least 5 characters) for TPA claim review.',
        });
      }

      const numericClaimPaise = Math.round(Number(claimedAmountPaise));
      if (!Number.isFinite(numericClaimPaise) || numericClaimPaise <= 0) {
        return res.status(400).json({ error: 'Claimed amount must be greater than ₹0.' });
      }
      if (numericClaimPaise > booking.totalPaise) {
        return res.status(400).json({
          error: `Claimed amount cannot exceed the completed care invoice total (${booking.totalPaise / 100} INR).`,
        });
      }
      if (numericClaimPaise > policy.remainingLimitPaise) {
        return res.status(400).json({
          error: 'Claimed amount exceeds the remaining coverage limit on this policy.',
        });
      }

      const existingClaims = await db
        .select()
        .from(insuranceClaims)
        .where(eq(insuranceClaims.bookingId, booking.id));
      const activeExisting = existingClaims.find((c) => c.status !== 'rejected');
      if (activeExisting) {
        return res.status(409).json({
          error: `Digital claim ${activeExisting.claimCode} already exists for booking ${booking.bookingCode}.`,
        });
      }

      const [linkedInvoice] = await db
        .select({ id: invoices.id })
        .from(invoices)
        .where(eq(invoices.bookingId, booking.id))
        .limit(1);

      const claimCode = `CLM-2026-${Math.floor(1000 + Math.random() * 8999)}`;
      const tpaReference = `TPA-BLR-${Math.floor(100000 + Math.random() * 899999)}`;

      const [claim] = await db
        .insert(insuranceClaims)
        .values({
          claimCode,
          policyId: policy.id,
          bookingId: booking.id,
          invoiceId: linkedInvoice?.id ?? null,
          customerUserId: currentUser.id,
          claimType: normalizedClaimType,
          diagnosisOrCareSummary: summary,
          claimedAmountPaise: numericClaimPaise,
          approvedAmountPaise: 0,
          status: 'submitted',
          tpaReference,
          reviewerNotes: '',
        })
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'INSURANCE_CLAIM_INITIATED',
        entityType: 'insurance_claim',
        entityId: claim.claimCode,
        details: {
          policyCode: policy.policyCode,
          bookingCode: booking.bookingCode,
          claimedAmountPaise: claim.claimedAmountPaise,
          tpaReference: claim.tpaReference,
        },
      });

      res.status(201).json({ claim });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to initiate digital claim' });
    }
  });

  // Medical Records: Download Single Record as Password-Encrypted PDF
  app.post('/api/v1/medical-records/:id/encrypted-pdf', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { pdfPassword } = (req.body || {}) as { pdfPassword?: string };
      const cleanedPassword = String(pdfPassword || '').trim();
      if (cleanedPassword.length < 6 || cleanedPassword.length > 64) {
        return res.status(400).json({
          error: 'Enter an encryption password between 6 and 64 characters to protect the PDF.',
        });
      }

      const [record] = await db
        .select()
        .from(medicalRecords)
        .where(eq(medicalRecords.id, req.params.id))
        .limit(1);

      if (!record) {
        return res.status(404).json({ error: 'Medical record not found.' });
      }

      const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);
      let isAuthorizedFamily = false;
      if (record.patientId && record.customerUserId !== currentUser.id && !isOpsOrAdmin) {
        const fam = await db
          .select()
          .from(familyAccess)
          .where(and(eq(familyAccess.patientId, record.patientId), eq(familyAccess.ownerUserId, currentUser.id)))
          .limit(1);
        isAuthorizedFamily = fam.length > 0;
      }

      if (record.customerUserId !== currentUser.id && !isAuthorizedFamily && !isOpsOrAdmin) {
        return res.status(403).json({
          error: 'Forbidden: Only the record owner, authorised family member, or Operations can export this record.',
        });
      }

      let patientName = currentUser.fullName;
      if (record.patientId) {
        const [pat] = await db
          .select({ patientName: patientProfiles.patientName })
          .from(patientProfiles)
          .where(eq(patientProfiles.id, record.patientId))
          .limit(1);
        if (pat?.patientName) patientName = pat.patientName;
      }

      const attachmentBuffer = await retrieveMedicalRecordAttachment(record);
      const pdfBuffer = buildEncryptedMedicalRecordPdf({
        record,
        patientName,
        customer: {
          karncareId: currentUser.karncareId,
          fullName: currentUser.fullName,
          email: currentUser.email,
        },
        attachmentBuffer,
        pdfPassword: cleanedPassword,
      });

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'MEDICAL_RECORD_ENCRYPTED_PDF_DOWNLOADED',
        entityType: 'medical_record',
        entityId: record.recordCode,
        details: {
          recordType: record.recordType,
          recordDate: record.recordDate,
          encryptedPdfBytes: pdfBuffer.byteLength,
        },
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="KARNCARE-${record.recordCode}-Encrypted.pdf"`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(pdfBuffer);
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to generate encrypted medical PDF',
      });
    }
  });

  // Medical Records: Export Chronological History Bundle as Password-Encrypted PDF
  app.post('/api/v1/medical-records/export-encrypted-pdf', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { pdfPassword, recordType } = (req.body || {}) as {
        pdfPassword?: string;
        recordType?: string;
      };
      const cleanedPassword = String(pdfPassword || '').trim();
      if (cleanedPassword.length < 6 || cleanedPassword.length > 64) {
        return res.status(400).json({
          error: 'Enter an encryption password between 6 and 64 characters to protect the exported PDF.',
        });
      }

      const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);
      const famRows = !isOpsOrAdmin
        ? await db
            .select({ patientId: familyAccess.patientId })
            .from(familyAccess)
            .where(eq(familyAccess.ownerUserId, currentUser.id))
        : [];
      const famIds = famRows.map((r) => r.patientId);

      const ownershipCondition = isOpsOrAdmin
        ? undefined
        : famIds.length > 0
          ? or(
              eq(medicalRecords.customerUserId, currentUser.id),
              inArray(medicalRecords.patientId, famIds)
            )
          : eq(medicalRecords.customerUserId, currentUser.id);

      const typeFilter =
        recordType === 'lab_report' || recordType === 'prescription' ? recordType : null;

      const allAccessible = await db
        .select({
          recordCode: medicalRecords.recordCode,
          recordType: medicalRecords.recordType,
          title: medicalRecords.title,
          issuerName: medicalRecords.issuerName,
          recordDate: medicalRecords.recordDate,
          clinicalNotes: medicalRecords.clinicalNotes,
          originalFileName: medicalRecords.originalFileName,
          sha256Checksum: medicalRecords.sha256Checksum,
          patientId: medicalRecords.patientId,
        })
        .from(medicalRecords)
        .where(
          ownershipCondition && typeFilter
            ? and(ownershipCondition, eq(medicalRecords.recordType, typeFilter))
            : ownershipCondition
              ? ownershipCondition
              : typeFilter
                ? eq(medicalRecords.recordType, typeFilter)
                : undefined
        )
        .orderBy(desc(medicalRecords.recordDate), desc(medicalRecords.createdAt));

      if (allAccessible.length === 0) {
        return res.status(404).json({ error: 'No matching medical records available to export.' });
      }

      const allPats = await db
        .select({ id: patientProfiles.id, patientName: patientProfiles.patientName })
        .from(patientProfiles);
      const patientNameById = new Map(allPats.map((p) => [p.id, p.patientName]));

      const pdfBuffer = buildChronologicalHistoryEncryptedPdf({
        records: allAccessible,
        patientNameById,
        customer: {
          karncareId: currentUser.karncareId,
          fullName: currentUser.fullName,
          email: currentUser.email,
        },
        pdfPassword: cleanedPassword,
      });

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'MEDICAL_HISTORY_ENCRYPTED_PDF_EXPORTED',
        entityType: 'medical_record_bundle',
        entityId: currentUser.karncareId,
        details: {
          recordCount: allAccessible.length,
          filterType: typeFilter || 'all',
          encryptedPdfBytes: pdfBuffer.byteLength,
        },
      });

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="KARNCARE-${currentUser.karncareId}-Medical-History-Encrypted.pdf"`
      );
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(pdfBuffer);
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to export chronological encrypted PDF',
      });
    }
  });

  // Referral Engine Endpoints (Unique Codes, Registration Attribution, Eligibility & Rewards)
  app.get('/api/v1/referrals/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const referralCode = await ensureUserReferralCode(currentUser.id);
      const events = await db
        .select()
        .from(referralEvents)
        .where(eq(referralEvents.referrerUserId, currentUser.id))
        .orderBy(desc(referralEvents.createdAt));
      const rewards = await db
        .select()
        .from(referralRewards)
        .where(eq(referralRewards.referrerUserId, currentUser.id))
        .orderBy(desc(referralRewards.createdAt));

      const totalEarnedPaise = rewards
        .filter((r) => r.status === 'credited' || r.status === 'approved')
        .reduce((acc, r) => acc + r.grossRewardPaise, 0);

      res.json({
        referralCode,
        referredByCode: currentUser.referredByCode || null,
        events,
        rewards,
        totalEarnedPaise,
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load referral summary' });
    }
  });

  app.post('/api/v1/referrals/code', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { regenerate } = (req.body || {}) as { regenerate?: boolean };
      const referralCode = regenerate
        ? await regenerateUserReferralCode(currentUser.id)
        : await ensureUserReferralCode(currentUser.id);
      res.json({ referralCode });
    } catch (error: unknown) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to manage referral code' });
    }
  });

  app.post('/api/v1/referrals/validate', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { referralCode } = req.body as { referralCode?: string };
      const result = await validateReferralCodeForUser({
        userId: currentUser.id,
        referralCode: referralCode || '',
      });
      res.status(result.valid ? 200 : 400).json(result);
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to validate referral code' });
    }
  });

  app.post('/api/v1/referrals/register', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { referralCode } = req.body as { referralCode?: string };
      if (!referralCode || !referralCode.trim()) {
        return res.status(400).json({ error: 'Referral code is required.' });
      }
      const result = await registerUserWithReferralCode({
        userId: currentUser.id,
        referralCode,
      });
      res.json(result);
    } catch (error: unknown) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Referral attribution failed' });
    }
  });

  app.post('/api/v1/referrals', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const { refereeName, refereeRole, refereeMobile, referralType } = req.body as {
        refereeName: string;
        refereeRole?: string;
        refereeMobile?: string;
        referralType?: string;
      };

      const ev = await createReferralInvite({
        referrerUserId: currentUser.id,
        refereeName: refereeName || '',
        refereeRole,
        refereeMobile,
        referralType,
      });

      res.json({ referral: ev });
    } catch (error: unknown) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to create referral' });
    }
  });

  // Automatic Audit Logging Middleware for ALL /api/v1/admin requests (reads, mutations, and 401/403 denials)
  app.use('/api/v1/admin', auditAdminRequest('/api/v1/admin'));

  // Admin: Maker-Checker Payout Approval & User Verification
  app.patch('/api/v1/admin/ledger/:id/approve', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'MAKER_CHECKER_PAYOUT_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can approve maker-checker payouts.',
        });
      }

      const { id } = req.params;
      const { decision } = req.body as { decision: 'approved' | 'rejected' };

      const [updated] = await db
        .update(ledgerEntries)
        .set({
          makerCheckerStatus: decision || 'approved',
          approvedByUserId: currentUser.id,
        })
        .where(eq(ledgerEntries.id, id))
        .returning();

      res.locals.auditAction = 'MAKER_CHECKER_PAYOUT_DECISION';
      res.locals.auditEntityType = 'ledger_entry';
      res.locals.auditEntityId = id;
      res.json({ ledgerEntry: updated });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Maker-checker approval failed' });
    }
  });

  app.post('/api/v1/admin/providers', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'PROVIDER_ONBOARD_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can onboard verified providers.',
        });
      }

      const { name, providerType, registrationNumber, licenceType, locality, basePricePaise } = req.body;
      const prefixMap: Record<string, string> = {
        agency: 'KCA',
        doctor: 'KCD',
        hospital: 'KCH',
        clinic: 'KCL',
        pharmacy: 'KCP',
        equipment_vendor: 'KCV',
        ambulance: 'KCM',
      };
      const code = `${prefixMap[providerType] || 'KCV'}-${Math.floor(100000 + Math.random() * 899999)}`;
      const [prov] = await db
        .insert(providers)
        .values({
          ownerUserId: currentUser.id,
          providerCode: code,
          providerType: String(providerType || 'clinic'),
          name: String(name),
          registrationNumber: String(registrationNumber || 'KA-REG-NEW'),
          licenceType: String(licenceType || 'Verified Partner Licence'),
          locality: String(locality || 'Indiranagar'),
          basePricePaise: Number(basePricePaise) || 100000,
          isVerified: true,
        })
        .returning();

      res.locals.auditAction = 'PROVIDER_ONBOARDED';
      res.locals.auditEntityType = 'provider';
      res.locals.auditEntityId = code;
      res.json({ provider: prov });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Provider onboarding failed' });
    }
  });

  app.patch('/api/v1/admin/users/:id/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'USER_STATUS_UPDATE_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can suspend or reactivate accounts.',
        });
      }

      const { id } = req.params;
      const { verificationStatus, isActive } = req.body as { verificationStatus?: string; isActive?: boolean };
      const [updated] = await db
        .update(users)
        .set({
          verificationStatus: verificationStatus ?? 'verified',
          isActive: isActive ?? true,
          updatedAt: new Date(),
        })
        .where(eq(users.id, id))
        .returning();

      res.locals.auditAction = 'USER_STATUS_UPDATED';
      res.locals.auditEntityType = 'user';
      res.locals.auditEntityId = updated.karncareId;
      res.json({ user: updated });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update user status' });
    }
  });

  // Admin: Query Immutable Audit Logs
  app.get('/api/v1/admin/audit-logs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'ADMIN_AUDIT_LOGS_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can query audit logs.',
        });
      }
      const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
      const rows = await db
        .select()
        .from(auditLogs)
        .orderBy(desc(auditLogs.createdAt))
        .limit(limit);
      res.locals.auditAction = 'ADMIN_AUDIT_LOGS_VIEWED';
      res.json({ auditLogs: rows });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load audit logs' });
    }
  });

  // Admin: Download / Preview Private Staff Verification Document from Firebase Cloud Storage
  app.get('/api/v1/admin/staff-documents/:id/file', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'STAFF_DOCUMENT_DOWNLOAD_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can access private staff verification documents.',
        });
      }

      const [doc] = await db.select().from(staffDocuments).where(eq(staffDocuments.id, req.params.id)).limit(1);
      if (!doc) {
        return res.status(404).json({ error: 'Staff document record not found.' });
      }

      const buffer = await downloadStaffDocumentBuffer(doc.storagePath);
      res.locals.auditAction = 'STAFF_DOCUMENT_INSPECTED';
      res.locals.auditEntityType = 'staff_document';
      res.locals.auditEntityId = doc.id;

      res.setHeader('Content-Type', doc.mimeType);
      res.setHeader('Content-Disposition', `inline; filename="${doc.originalFileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Unable to retrieve staff document' });
    }
  });

  // Admin: Approve or Reject Staff Verification Document (Triggers Profile & Bank Status Update)
  app.patch('/api/v1/admin/staff-documents/:id/verify', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'STAFF_DOCUMENT_VERIFY_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can verify staff documents.',
        });
      }

      const { decision, reviewNotes } = req.body as {
        decision?: 'approved' | 'rejected';
        reviewNotes?: string;
      };
      if (decision !== 'approved' && decision !== 'rejected') {
        return res.status(400).json({ error: 'Verification decision must be "approved" or "rejected".' });
      }
      if (decision === 'rejected' && (!reviewNotes || !reviewNotes.trim())) {
        return res.status(400).json({
          error: 'Rejection remarks are required so the staff member knows what document to re-upload.',
        });
      }

      const [existingDoc] = await db
        .select()
        .from(staffDocuments)
        .where(eq(staffDocuments.id, req.params.id))
        .limit(1);
      if (!existingDoc) {
        return res.status(404).json({ error: 'Staff document record not found.' });
      }

      const { updatedDoc, compliance } = await withTransaction(async (tx) => {
        const [docRow] = await tx
          .update(staffDocuments)
          .set({
            verificationStatus: decision,
            reviewedByUserId: currentUser.id,
            reviewNotes: typeof reviewNotes === 'string' ? reviewNotes.trim() : '',
            reviewedAt: new Date(),
          })
          .where(eq(staffDocuments.id, existingDoc.id))
          .returning();

        const [staffProfile] = await tx
          .select()
          .from(staffProfiles)
          .where(eq(staffProfiles.id, existingDoc.staffId))
          .limit(1);

        const allDocs = await tx
          .select()
          .from(staffDocuments)
          .where(eq(staffDocuments.staffId, existingDoc.staffId))
          .orderBy(desc(staffDocuments.createdAt));

        const summary = evaluateStaffDocumentCompliance(
          staffProfile?.category || 'caretaker',
          allDocs
        );

        const profileUpdate: { verificationStatus: string; bankVerified?: boolean } = {
          verificationStatus: summary.recommendedProfileStatus,
        };
        if (existingDoc.documentType === 'bank_proof') {
          profileUpdate.bankVerified = decision === 'approved';
        }

        await tx
          .update(staffProfiles)
          .set(profileUpdate)
          .where(eq(staffProfiles.id, existingDoc.staffId));

        return { updatedDoc: docRow, compliance: summary };
      });

      res.locals.auditAction =
        decision === 'approved' ? 'STAFF_DOCUMENT_APPROVED' : 'STAFF_DOCUMENT_REJECTED';
      res.locals.auditEntityType = 'staff_document';
      res.locals.auditEntityId = updatedDoc.id;

      res.json({ document: updatedDoc, compliance });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Verification update failed' });
    }
  });

  app.patch('/api/v1/admin/incident-reports/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'INCIDENT_REPORT_UPDATE_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can update incident report status.',
        });
      }

      const { status } = req.body as { status?: string };
      if (!status || !['submitted', 'under_review', 'escalated', 'resolved'].includes(status)) {
        return res.status(400).json({ error: 'Invalid incident report status.' });
      }

      const [updated] = await db
        .update(incidentReports)
        .set({ status })
        .where(eq(incidentReports.id, req.params.id))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: 'Incident report not found.' });
      }

      res.locals.auditAction = 'INCIDENT_REPORT_STATUS_UPDATED';
      res.locals.auditEntityType = 'incident_report';
      res.locals.auditEntityId = updated.reportCode;
      res.json({ incidentReport: updated });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update incident report' });
    }
  });

  // Operations / Super Admin: Review & Settle Digital Health Insurance Claims
  app.patch('/api/v1/admin/insurance-claims/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'ADMIN_INSURANCE_CLAIM_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can review insurance claims.',
        });
      }

      const { status, approvedAmountPaise, reviewerNotes } = req.body as {
        status?: string;
        approvedAmountPaise?: number;
        reviewerNotes?: string;
      };

      const allowedStatuses = ['under_tpa_review', 'approved', 'settled', 'rejected'];
      if (!status || !allowedStatuses.includes(status)) {
        return res.status(400).json({
          error: "Invalid claim status. Expected 'under_tpa_review', 'approved', 'settled', or 'rejected'.",
        });
      }

      const cleanedNotes = String(reviewerNotes || '').trim().slice(0, 400);
      if (status === 'rejected' && !cleanedNotes) {
        return res.status(400).json({
          error: 'Reviewer remarks are required when rejecting an insurance claim.',
        });
      }

      const result = await withTransaction(async (tx) => {
        const [claim] = await tx
          .select()
          .from(insuranceClaims)
          .where(eq(insuranceClaims.id, req.params.id))
          .limit(1);
        if (!claim) {
          return { ok: false as const, errorStatus: 404 as const, errorMessage: 'Insurance claim not found.' };
        }

        const [policy] = await tx
          .select()
          .from(insurancePolicies)
          .where(eq(insurancePolicies.id, claim.policyId))
          .limit(1);
        if (!policy) {
          return { ok: false as const, errorStatus: 404 as const, errorMessage: 'Linked insurance policy not found.' };
        }

        const wasDeducted = ['approved', 'settled'].includes(claim.status);
        const willBeDeducted = ['approved', 'settled'].includes(status);

        let nextApprovedPaise = claim.approvedAmountPaise;
        let nextRemainingLimitPaise = policy.remainingLimitPaise;

        if (!wasDeducted && willBeDeducted) {
          const requestedApproved =
            approvedAmountPaise !== undefined && Number.isFinite(Number(approvedAmountPaise))
              ? Math.round(Number(approvedAmountPaise))
              : claim.claimedAmountPaise;
          if (requestedApproved <= 0 || requestedApproved > claim.claimedAmountPaise) {
            return {
              ok: false as const,
              errorStatus: 400 as const,
              errorMessage: 'Approved amount must be greater than ₹0 and at most the claimed amount.',
            };
          }
          if (requestedApproved > policy.remainingLimitPaise) {
            return {
              ok: false as const,
              errorStatus: 400 as const,
              errorMessage: 'Approved amount exceeds remaining coverage limit on the policy.',
            };
          }
          nextApprovedPaise = requestedApproved;
          nextRemainingLimitPaise = policy.remainingLimitPaise - requestedApproved;
        } else if (wasDeducted && status === 'rejected') {
          nextRemainingLimitPaise = Math.min(
            policy.coverageLimitPaise,
            policy.remainingLimitPaise + claim.approvedAmountPaise
          );
          nextApprovedPaise = 0;
        } else if (status === 'rejected') {
          nextApprovedPaise = 0;
        }

        const [updatedPolicy] =
          nextRemainingLimitPaise !== policy.remainingLimitPaise
            ? await tx
                .update(insurancePolicies)
                .set({ remainingLimitPaise: nextRemainingLimitPaise })
                .where(eq(insurancePolicies.id, policy.id))
                .returning()
            : [policy];

        const [updatedClaim] = await tx
          .update(insuranceClaims)
          .set({
            status,
            approvedAmountPaise: nextApprovedPaise,
            reviewerNotes: cleanedNotes,
            reviewedByUserId: currentUser.id,
            reviewedAt: new Date(),
          })
          .where(eq(insuranceClaims.id, claim.id))
          .returning();

        return { ok: true as const, updatedClaim, updatedPolicy };
      });

      if (!result.ok) {
        return res.status(result.errorStatus).json({ error: result.errorMessage });
      }

      res.locals.auditAction = 'ADMIN_INSURANCE_CLAIM_REVIEWED';
      res.locals.auditEntityType = 'insurance_claim';
      res.locals.auditEntityId = result.updatedClaim.claimCode;
      res.json({ claim: result.updatedClaim, policy: result.updatedPolicy });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to update insurance claim' });
    }
  });

  // Database metrics summary for Admin KPIs (safe read)
  app.get('/api/v1/admin/stats', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const [userCount] = await db.select({ c: sql<number>`count(*)::int` }).from(users);
      const [bookingCount] = await db.select({ c: sql<number>`count(*)::int` }).from(bookings);
      res.locals.auditAction = 'ADMIN_STATS_VIEWED';
      res.json({
        totalUsers: userCount?.c ?? 0,
        totalBookings: bookingCount?.c ?? 0,
        poolMetrics: getPoolMetrics(),
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load stats' });
    }
  });

  // Real-time Operational & Financial Analytics for OperationsAdminView Recharts Dashboard
  app.get('/api/v1/admin/analytics', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'ADMIN_ANALYTICS_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can access dashboard analytics.',
        });
      }

      const statusParam = typeof req.query.status === 'string' ? req.query.status : 'all';

      const [allBookings, allLedgers, allStaff, activeAlerts] = await Promise.all([
        db.select().from(bookings).orderBy(bookings.scheduledStart),
        db.select().from(ledgerEntries).orderBy(ledgerEntries.createdAt),
        db.select().from(staffProfiles),
        db.select().from(emergencyAlerts).where(eq(emergencyAlerts.status, 'active')),
      ]);

      const filteredBookings = allBookings.filter((b) => {
        if (statusParam === 'completed') return b.status === 'completed';
        if (statusParam === 'active') {
          return ['confirmed', 'active_duty', 'replacement_pending', 'pending_provider'].includes(b.status);
        }
        return true;
      });

      const trendMap = new Map<
        string,
        {
          date: string;
          label: string;
          totalBookings: number;
          completedBookings: number;
          activeBookings: number;
          grossRevenuePaise: number;
          platformRevenuePaise: number;
        }
      >();

      const localityMap = new Map<
        string,
        {
          locality: string;
          bookingsCount: number;
          completedBookings: number;
          grossRevenuePaise: number;
        }
      >();

      for (const b of filteredBookings) {
        const dt = new Date(b.scheduledStart || b.createdAt);
        const dateKey = dt.toISOString().slice(0, 10);
        const label = dt.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
        const existing = trendMap.get(dateKey) ?? {
          date: dateKey,
          label,
          totalBookings: 0,
          completedBookings: 0,
          activeBookings: 0,
          grossRevenuePaise: 0,
          platformRevenuePaise: 0,
        };
        existing.totalBookings += 1;
        if (b.status === 'completed') existing.completedBookings += 1;
        if (['confirmed', 'active_duty', 'replacement_pending'].includes(b.status)) {
          existing.activeBookings += 1;
        }
        existing.grossRevenuePaise += b.totalPaise;
        existing.platformRevenuePaise += b.platformFeePaise;
        trendMap.set(dateKey, existing);

        const locKey = b.locality || 'Bengaluru';
        const locEntry = localityMap.get(locKey) ?? {
          locality: locKey,
          bookingsCount: 0,
          completedBookings: 0,
          grossRevenuePaise: 0,
        };
        locEntry.bookingsCount += 1;
        if (b.status === 'completed') locEntry.completedBookings += 1;
        locEntry.grossRevenuePaise += b.totalPaise;
        localityMap.set(locKey, locEntry);
      }

      const bookingTrends = Array.from(trendMap.values())
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((row) => ({
          ...row,
          grossRevenueInr: Math.round(row.grossRevenuePaise / 100),
          platformRevenueInr: Math.round(row.platformRevenuePaise / 100),
        }));

      const bookingsByLocality = Array.from(localityMap.values())
        .sort((a, b) => b.grossRevenuePaise - a.grossRevenuePaise)
        .map((row) => ({
          ...row,
          grossRevenueInr: Math.round(row.grossRevenuePaise / 100),
        }));

      const ledgerMeta: Array<{ type: string; label: string }> = [
        { type: 'customer_payment', label: 'Customer Payment' },
        { type: 'staff_earnings', label: 'Staff Earnings' },
        { type: 'provider_settlement', label: 'Provider Settlement' },
        { type: 'vendor_commission', label: 'Vendor Commission' },
        { type: 'platform_revenue', label: 'Platform Revenue' },
        { type: 'customer_service_credit', label: 'Service Credit' },
        { type: 'referral_reward', label: 'Referral Reward' },
        { type: 'refund', label: 'Refunds' },
      ];

      const revenueByLedger = ledgerMeta.map(({ type, label }) => {
        const matching = allLedgers.filter((l) => l.ledgerType === type);
        const totalPaise = matching.reduce((sum, l) => sum + l.amountPaise, 0);
        const pendingCheckerCount = matching.filter(
          (l) => l.makerCheckerStatus === 'pending_checker'
        ).length;
        return {
          ledgerType: type,
          label,
          entryCount: matching.length,
          totalPaise,
          totalInr: Math.round(totalPaise / 100),
          pendingCheckerCount,
        };
      });

      const staffCategoryOrder: Array<{ category: string; label: string }> = [
        { category: 'bsc_nursing', label: 'BSc Nursing' },
        { category: 'gnm', label: 'GNM Nurse' },
        { category: 'anm', label: 'ANM Nurse' },
        { category: 'trained_caregiver', label: 'Trained Caregiver' },
        { category: 'caretaker', label: 'Home Caretaker' },
        { category: 'registered_nurse', label: 'Registered Nurse' },
      ];

      const staffByCategory = staffCategoryOrder
        .map(({ category, label }) => {
          const matching = allStaff.filter((s) => s.category === category);
          return {
            category,
            label,
            totalCount: matching.length,
            verifiedCount: matching.filter((s) => s.verificationStatus === 'verified').length,
            onDutyCount: matching.filter((s) => s.availabilityStatus === 'on_duty').length,
            availableCount: matching.filter((s) => s.availabilityStatus === 'available').length,
            offDutyCount: matching.filter((s) => s.availabilityStatus === 'off_duty').length,
            replacementPendingCount: matching.filter(
              (s) => s.availabilityStatus === 'replacement_pending'
            ).length,
          };
        })
        .filter((row) => row.totalCount > 0 || row.category !== 'registered_nurse');

      const grossRevenuePaise = filteredBookings.reduce((sum, b) => sum + b.totalPaise, 0);
      const platformRevenuePaise = allLedgers
        .filter((l) => l.ledgerType === 'platform_revenue')
        .reduce((sum, l) => sum + l.amountPaise, 0);

      res.locals.auditAction = 'ADMIN_ANALYTICS_VIEWED';
      res.locals.auditEntityType = 'analytics';
      res.locals.auditEntityId = 'DASHBOARD';
      res.json({
        generatedAt: new Date().toISOString(),
        filterStatus: statusParam,
        summary: {
          totalBookings: filteredBookings.length,
          completedBookings: filteredBookings.filter((b) => b.status === 'completed').length,
          activeBookings: filteredBookings.filter((b) =>
            ['confirmed', 'active_duty', 'replacement_pending'].includes(b.status)
          ).length,
          grossRevenuePaise,
          platformRevenuePaise,
          totalStaffCount: allStaff.length,
          verifiedStaffCount: allStaff.filter((s) => s.verificationStatus === 'verified').length,
          activeStaffCount: allStaff.filter((s) => s.availabilityStatus === 'on_duty').length,
          availableStaffCount: allStaff.filter((s) => s.availabilityStatus === 'available').length,
          offDutyStaffCount: allStaff.filter((s) => s.availabilityStatus === 'off_duty').length,
          replacementPendingStaffCount: allStaff.filter(
            (s) => s.availabilityStatus === 'replacement_pending'
          ).length,
          activeSosCount: activeAlerts.length,
        },
        bookingTrends,
        bookingsByLocality,
        revenueByLedger,
        staffByCategory,
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load analytics' });
    }
  });

  // Admin: Referral Events & Rewards Oversight
  app.get('/api/v1/admin/referrals', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      if (!['operations', 'super_admin'].includes(currentUser.role)) {
        res.locals.auditAction = 'ADMIN_REFERRALS_DENIED';
        return res.status(403).json({
          error: 'Forbidden: Only Operations or Super Admin can inspect all referral records.',
        });
      }

      const [events, rewards] = await Promise.all([
        db.select().from(referralEvents).orderBy(desc(referralEvents.createdAt)),
        db.select().from(referralRewards).orderBy(desc(referralRewards.createdAt)),
      ]);

      const creditedRewardsPaise = rewards
        .filter((r) => r.status === 'credited' || r.status === 'approved')
        .reduce((sum, r) => sum + r.grossRewardPaise, 0);

      res.locals.auditAction = 'ADMIN_REFERRALS_VIEWED';
      res.json({
        summary: {
          totalEvents: events.length,
          totalRewardsIssued: rewards.length,
          creditedRewardsPaise,
          rejectedEvents: events.filter((e) => e.status === 'rejected').length,
        },
        referralEvents: events,
        referralRewards: rewards,
      });
    } catch (error: unknown) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to load referral records' });
    }
  });

  // Real-Time Care Coordinator Chat (Active Care Plan Q&A)
  app.get('/api/v1/care-coordinator/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);
      const requestedCustomerId =
        typeof req.query.customerUserId === 'string' ? req.query.customerUserId.trim() : '';
      const targetCustomerId =
        isOpsOrAdmin && requestedCustomerId ? requestedCustomerId : currentUser.id;

      let rows = await db
        .select()
        .from(careCoordinatorMessages)
        .where(eq(careCoordinatorMessages.customerUserId, targetCustomerId))
        .orderBy(asc(careCoordinatorMessages.createdAt))
        .limit(120);

      if (rows.length === 0 && targetCustomerId === currentUser.id) {
        const [activePlan] = await db
          .select()
          .from(bookings)
          .where(eq(bookings.customerUserId, currentUser.id))
          .orderBy(desc(bookings.createdAt))
          .limit(1);

        const welcomeText = activePlan
          ? `Namaste ${currentUser.fullName}, I am Meera Krishnan, your assigned Karncare Care Coordinator for plan ${activePlan.bookingCode}. Ask me anything about shift timings, OTP check-in, medication schedules, or nurse handover.`
          : `Namaste ${currentUser.fullName}, I am Meera Krishnan, your assigned Karncare Care Coordinator. Ask any questions about home nursing shifts, active care plans, or 24-hour handover protocols.`;

        const [welcomeRow] = await db
          .insert(careCoordinatorMessages)
          .values({
            customerUserId: currentUser.id,
            bookingId: activePlan?.id ?? null,
            coordinatorId: 'KCO-100001',
            coordinatorName: 'Meera Krishnan · Senior Care Coordinator',
            senderUserId: null,
            senderRole: 'coordinator',
            senderName: 'Meera Krishnan (Care Coordinator)',
            messageText: welcomeText,
            isRead: false,
          })
          .returning();

        rows = [welcomeRow];
      }

      const opsConnected = Array.from(coordinatorSockets.values()).some((s) =>
        ['operations', 'super_admin'].includes(s.role)
      );

      res.json({
        coordinator: {
          coordinatorId: 'KCO-100001',
          name: 'Meera Krishnan',
          title: 'Senior Care Coordinator · Lavikarnshika Ops Desk',
          deskPhoneMasked: maskMobileNumber('+91-80-4120-9000'),
          online: opsConnected,
        },
        messages: rows,
      });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to load Care Coordinator chat messages',
      });
    }
  });

  app.post('/api/v1/care-coordinator/messages', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);
      const { messageText, bookingId, targetCustomerUserId } = req.body as {
        messageText?: string;
        bookingId?: string | null;
        targetCustomerUserId?: string;
      };

      const cleaned = typeof messageText === 'string' ? messageText.trim() : '';
      if (!cleaned) {
        return res.status(400).json({ error: 'Message text cannot be empty.' });
      }
      if (cleaned.length > 1500) {
        return res.status(400).json({ error: 'Message must be 1500 characters or fewer.' });
      }

      const customerUserId =
        isOpsOrAdmin && typeof targetCustomerUserId === 'string' && targetCustomerUserId.trim()
          ? targetCustomerUserId.trim()
          : currentUser.id;

      let validatedBookingId: string | null = null;
      if (typeof bookingId === 'string' && bookingId.trim()) {
        const [ownedBooking] = await db
          .select({ id: bookings.id })
          .from(bookings)
          .where(and(eq(bookings.id, bookingId.trim()), eq(bookings.customerUserId, customerUserId)))
          .limit(1);
        if (!ownedBooking) {
          return res.status(403).json({ error: 'Referenced care plan booking does not belong to this account.' });
        }
        validatedBookingId = ownedBooking.id;
      }

      const senderRole =
        isOpsOrAdmin && customerUserId !== currentUser.id ? 'coordinator' : 'customer';

      const [created] = await db
        .insert(careCoordinatorMessages)
        .values({
          customerUserId,
          bookingId: validatedBookingId,
          coordinatorId: 'KCO-100001',
          coordinatorName: 'Meera Krishnan · Senior Care Coordinator',
          senderUserId: currentUser.id,
          senderRole,
          senderName:
            senderRole === 'coordinator'
              ? `${currentUser.fullName} (Care Coordinator)`
              : currentUser.fullName,
          messageText: cleaned,
          isRead: false,
        })
        .returning();

      await recordAuditLog({
        actorUserId: currentUser.id,
        actorKarncareId: currentUser.karncareId,
        action: 'CARE_COORDINATOR_MESSAGE_SENT',
        entityType: 'care_coordinator_message',
        entityId: created.id,
        details: { customerUserId, bookingId: validatedBookingId, senderRole },
      });

      broadcastCoordinatorPayload(customerUserId, {
        type: 'chat:message',
        message: created,
      });

      res.status(201).json({ message: created });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to send Care Coordinator message',
      });
    }
  });

  app.patch('/api/v1/care-coordinator/messages/read', requireAuth, async (req: AuthRequest, res) => {
    try {
      const currentUser = await getOrCreateUser(req.user!.uid, req.user!.email || '');
      const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser.role);
      const { customerUserId } = (req.body || {}) as { customerUserId?: string };
      const targetCustomerId =
        isOpsOrAdmin && typeof customerUserId === 'string' && customerUserId.trim()
          ? customerUserId.trim()
          : currentUser.id;

      await db
        .update(careCoordinatorMessages)
        .set({ isRead: true })
        .where(eq(careCoordinatorMessages.customerUserId, targetCustomerId));

      res.json({ ok: true });
    } catch (error: unknown) {
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to mark messages read',
      });
    }
  });

  // Vite Dev Middleware or Static Production Build
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`KARNCARE API & Web Server running on port ${PORT}`);
  });

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws/care-coordinator') {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    const authTimeout = setTimeout(() => {
      if (!coordinatorSockets.has(ws)) {
        ws.close(4001, 'Authentication timeout');
      }
    }, 10_000);

    ws.on('message', async (raw) => {
      try {
        const data = JSON.parse(raw.toString()) as {
          type?: string;
          token?: string;
          customerUserId?: string;
        };
        if (data.type === 'auth' && typeof data.token === 'string') {
          const decoded = await adminAuth.verifyIdToken(data.token);
          const dbUser = await getOrCreateUser(decoded.uid, decoded.email || '');
          clearTimeout(authTimeout);
          const isOps = ['operations', 'super_admin'].includes(dbUser.role);
          const subscribedCustomerId =
            isOps && typeof data.customerUserId === 'string' && data.customerUserId.trim()
              ? data.customerUserId.trim()
              : dbUser.id;
          coordinatorSockets.set(ws, {
            userId: dbUser.id,
            role: dbUser.role,
            fullName: dbUser.fullName,
            subscribedCustomerId,
          });
          ws.send(
            JSON.stringify({
              type: 'chat:ready',
              userId: dbUser.id,
              role: dbUser.role,
              subscribedCustomerId,
            })
          );
        } else if (data.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        if (!coordinatorSockets.has(ws)) {
          ws.close(4003, 'Unauthorized WebSocket token');
        }
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      coordinatorSockets.delete(ws);
    });
  });

  const handleShutdown = async (signal: string) => {
    console.log(`Received ${signal}. Closing HTTP server and draining SQL pool...`);
    wss.close();
    server.close(async () => {
      await shutdownPool();
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => void handleShutdown('SIGTERM'));
  process.on('SIGINT', () => void handleShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start KARNCARE server:', err);
  process.exit(1);
});
