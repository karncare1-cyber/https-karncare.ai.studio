import crypto from 'crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { medicalRecords, medicationReminders } from '../db/schema.ts';

const MAX_BOX_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB max after browser resize

const ALLOWED_PHOTO_PREFIXES: Array<{ regex: RegExp; mime: 'image/jpeg' | 'image/png' | 'image/webp' }> = [
  { regex: /^data:image\/jpe?g;base64,([A-Za-z0-9+/=]+)$/i, mime: 'image/jpeg' },
  { regex: /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/i, mime: 'image/png' },
  { regex: /^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/i, mime: 'image/webp' },
];

function matchesPhotoMagicBytes(buf: Buffer, mime: 'image/jpeg' | 'image/png' | 'image/webp'): boolean {
  if (buf.length < 12) return false;
  if (mime === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mime === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

export function sanitizeMedicineBoxPhotoUri(rawDataUrl: unknown): string {
  if (rawDataUrl === undefined || rawDataUrl === null) return '';
  const trimmed = String(rawDataUrl).trim();
  if (!trimmed) return '';

  let matchedMime: 'image/jpeg' | 'image/png' | 'image/webp' | null = null;
  let base64Body = '';

  for (const candidate of ALLOWED_PHOTO_PREFIXES) {
    const match = trimmed.match(candidate.regex);
    if (match) {
      matchedMime = candidate.mime;
      base64Body = match[1];
      break;
    }
  }

  if (!matchedMime || !base64Body) {
    throw new Error('Medicine box photo must be a valid JPEG, PNG, or WEBP camera capture.');
  }

  const buf = Buffer.from(base64Body, 'base64');
  if (buf.byteLength === 0) {
    throw new Error('Captured medicine box photo is empty.');
  }
  if (buf.byteLength > MAX_BOX_PHOTO_BYTES) {
    throw new Error('Medicine box photo exceeds the 2 MB limit.');
  }
  if (!matchesPhotoMagicBytes(buf, matchedMime)) {
    throw new Error('Captured photo file signature does not match a valid image.');
  }

  // Re-serialize strictly from validated bytes to guarantee a safe data:image URI
  return `data:${matchedMime};base64,${buf.toString('base64')}`;
}

export function normalizeDailyReminderTimes(rawTimes: unknown): string[] {
  if (!Array.isArray(rawTimes)) {
    throw new Error('Provide at least one daily alert time in HH:MM format.');
  }

  const timeRegex = /^([01]\d|2[0-3]):([0-5]\d)$/;
  const validSet = new Set<string>();
  for (const item of rawTimes) {
    const cleaned = String(item || '').trim();
    if (!timeRegex.test(cleaned)) {
      throw new Error(`Invalid alert time "${cleaned}". Expected 24-hour HH:MM format.`);
    }
    validSet.add(cleaned);
  }

  const sorted = Array.from(validSet).sort((a, b) => a.localeCompare(b));
  if (sorted.length === 0 || sorted.length > 6) {
    throw new Error('Schedule between 1 and 6 daily alert times per medication.');
  }
  return sorted;
}

export function inferFrequencyLabel(
  times: string[],
  requested?: string
): 'once_daily' | 'twice_daily' | 'thrice_daily' | 'custom_daily' {
  if (
    requested &&
    ['once_daily', 'twice_daily', 'thrice_daily', 'custom_daily'].includes(requested)
  ) {
    return requested as 'once_daily' | 'twice_daily' | 'thrice_daily' | 'custom_daily';
  }
  if (times.length === 1) return 'once_daily';
  if (times.length === 2) return 'twice_daily';
  if (times.length === 3) return 'thrice_daily';
  return 'custom_daily';
}

export interface RefillTrackerInput {
  stockUnitsRemaining?: unknown;
  packSizeUnits?: unknown;
  unitsPerDose?: unknown;
  refillAlertDaysBefore?: unknown;
}

export interface NormalizedRefillTrackerConfig {
  stockUnitsRemaining: number | null;
  packSizeUnits: number | null;
  unitsPerDose: number;
  refillAlertDaysBefore: number;
}

function roundToTwo(val: number): number {
  return Math.round(val * 100) / 100;
}

export function normalizeRefillTrackerConfig(
  input: RefillTrackerInput,
  fallback?: NormalizedRefillTrackerConfig
): NormalizedRefillTrackerConfig {
  let stockUnitsRemaining: number | null = fallback ? fallback.stockUnitsRemaining : null;
  if (input.stockUnitsRemaining !== undefined) {
    if (input.stockUnitsRemaining === null || input.stockUnitsRemaining === '') {
      stockUnitsRemaining = null;
    } else {
      const parsed = Number(input.stockUnitsRemaining);
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10000) {
        throw new Error('Supply remaining must be a number between 0 and 10,000 units.');
      }
      stockUnitsRemaining = roundToTwo(parsed);
    }
  }

  let unitsPerDose = fallback ? fallback.unitsPerDose : 1;
  if (input.unitsPerDose !== undefined && input.unitsPerDose !== null && input.unitsPerDose !== '') {
    const parsed = Number(input.unitsPerDose);
    if (!Number.isFinite(parsed) || parsed < 0.25 || parsed > 100) {
      throw new Error('Units per dose must be between 0.25 and 100.');
    }
    unitsPerDose = roundToTwo(parsed);
  }

  let packSizeUnits: number | null = fallback ? fallback.packSizeUnits : null;
  if (input.packSizeUnits !== undefined) {
    if (input.packSizeUnits === null || input.packSizeUnits === '') {
      packSizeUnits = null;
    } else {
      const parsed = Number(input.packSizeUnits);
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > 10000) {
        throw new Error('Pack size must be between 1 and 10,000 units.');
      }
      packSizeUnits = roundToTwo(parsed);
    }
  } else if (packSizeUnits === null && stockUnitsRemaining !== null && stockUnitsRemaining >= 1) {
    packSizeUnits = stockUnitsRemaining;
  }

  let refillAlertDaysBefore = fallback ? fallback.refillAlertDaysBefore : 3;
  if (
    input.refillAlertDaysBefore !== undefined &&
    input.refillAlertDaysBefore !== null &&
    input.refillAlertDaysBefore !== ''
  ) {
    const parsed = Math.round(Number(input.refillAlertDaysBefore));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 30) {
      throw new Error('Refill alert lead time must be between 1 and 30 days.');
    }
    refillAlertDaysBefore = parsed;
  }

  return {
    stockUnitsRemaining,
    packSizeUnits,
    unitsPerDose,
    refillAlertDaysBefore,
  };
}

export function computeEffectiveStockForAdjustment(params: {
  stockUnitsRemaining: number;
  unitsPerDose: number;
  reminderTimesCount: number;
  stockUpdatedAt: Date | null;
  now?: Date;
}): number {
  const now = params.now ?? new Date();
  const dailyUnits = Math.max(1, params.reminderTimesCount) * Math.max(0.25, params.unitsPerDose);
  const elapsedDays = params.stockUpdatedAt
    ? Math.max(0, (now.getTime() - params.stockUpdatedAt.getTime()) / 86_400_000)
    : 0;
  return roundToTwo(Math.max(0, params.stockUnitsRemaining - elapsedDays * dailyUnits));
}

export async function ensureStarterMedicationReminderForUser(params: {
  userId: string;
}): Promise<void> {
  const existing = await db
    .select({ id: medicationReminders.id })
    .from(medicationReminders)
    .where(eq(medicationReminders.customerUserId, params.userId))
    .limit(1);

  if (existing.length > 0) return;

  const [rxRecord] = await db
    .select({
      id: medicalRecords.id,
      patientId: medicalRecords.patientId,
    })
    .from(medicalRecords)
    .where(
      and(
        eq(medicalRecords.customerUserId, params.userId),
        eq(medicalRecords.recordType, 'prescription')
      )
    )
    .orderBy(desc(medicalRecords.recordDate), desc(medicalRecords.createdAt))
    .limit(1);

  if (!rxRecord) return;

  const suffix = crypto.randomInt(1000, 9999);
  await db.insert(medicationReminders).values({
    reminderCode: `MEDR-2026-${suffix}`,
    customerUserId: params.userId,
    patientId: rxRecord.patientId,
    medicalRecordId: rxRecord.id,
    medicationName: 'Metformin SR 500mg + Telmisartan 40mg',
    dosageInstructions: '1 tab Metformin after breakfast & dinner; 1 tab Telmisartan at 08:00 AM',
    reminderTimes: ['08:00', '20:00'],
    frequencyLabel: 'twice_daily',
    boxPhotoUri: '',
    stockUnitsRemaining: 6,
    packSizeUnits: 30,
    unitsPerDose: 1,
    refillAlertDaysBefore: 3,
    stockUpdatedAt: new Date(),
    isActive: true,
  });
}
