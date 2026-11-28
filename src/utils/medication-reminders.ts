import type { MedicationReminderRecord } from '../types/karncare.ts';

const FIRED_MED_ALERTS_KEY = 'karncare_med_alerts_fired_v1';

export function safeMedicinePhotoSrc(uri: string | null | undefined): string | null {
  if (!uri || typeof uri !== 'string') return null;
  const trimmed = uri.trim();
  if (
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/webp;base64,') ||
    trimmed.startsWith('https://storage.googleapis.com/')
  ) {
    return trimmed;
  }
  return null;
}

export function formatTime24To12(hhmm: string): string {
  const match = hhmm.match(/^(\d{2}):(\d{2})$/);
  if (!match) return hhmm;
  const h24 = Number(match[1]);
  const mins = match[2];
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${mins} ${period}`;
}

export function getTodayDateKey(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function wasTakenToday(lastTakenAt: string | null | undefined, now: Date = new Date()): boolean {
  if (!lastTakenAt) return false;
  const dt = new Date(lastTakenAt);
  if (Number.isNaN(dt.getTime())) return false;
  return getTodayDateKey(dt) === getTodayDateKey(now);
}

export function getNextReminderOccurrence(
  times: string[],
  now: Date = new Date()
): { time24: string; label12: string; minutesAway: number; countdownText: string; isTomorrow: boolean } | null {
  if (!Array.isArray(times) || times.length === 0) return null;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const parsed = times
    .map((t) => {
      const m = t.match(/^(\d{2}):(\d{2})$/);
      if (!m) return null;
      return {
        time24: t,
        totalMins: Number(m[1]) * 60 + Number(m[2]),
      };
    })
    .filter((v): v is { time24: string; totalMins: number } => Boolean(v))
    .sort((a, b) => a.totalMins - b.totalMins);

  if (parsed.length === 0) return null;

  const upcomingToday = parsed.find((slot) => slot.totalMins >= nowMinutes);
  const chosen = upcomingToday ?? parsed[0];
  const isTomorrow = !upcomingToday;
  const minutesAway = isTomorrow
    ? 24 * 60 - nowMinutes + chosen.totalMins
    : chosen.totalMins - nowMinutes;

  let countdownText = 'Due now';
  if (minutesAway > 0) {
    const hrs = Math.floor(minutesAway / 60);
    const mins = minutesAway % 60;
    if (hrs === 0) countdownText = `in ${mins}m`;
    else if (mins === 0) countdownText = `in ${hrs}h`;
    else countdownText = `in ${hrs}h ${mins}m`;
  }

  return {
    time24: chosen.time24,
    label12: formatTime24To12(chosen.time24),
    minutesAway,
    countdownText,
    isTomorrow,
  };
}

export function getFiredMedicationAlertKeys(): Set<string> {
  try {
    const raw = window.localStorage.getItem(FIRED_MED_ALERTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function markMedicationAlertFired(key: string): void {
  try {
    const existing = getFiredMedicationAlertKeys();
    existing.add(key);
    // Keep last 120 entries to prevent unbounded storage growth
    const trimmed = Array.from(existing).slice(-120);
    window.localStorage.setItem(FIRED_MED_ALERTS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota restrictions
  }
}

export interface RefillForecast {
  isTracked: boolean;
  dailyUnits: number;
  unitsPerDose: number;
  dosesPerDay: number;
  estimatedUnitsRemaining: number;
  packSizeUnits: number | null;
  percentRemaining: number | null;
  daysRemaining: number | null;
  daysRemainingLabel: string;
  estimatedRunoutDate: Date | null;
  runoutDateLabel: string | null;
  alertThresholdDays: number;
  alertTriggerDate: Date | null;
  alertDateLabel: string | null;
  status: 'untracked' | 'healthy' | 'refill_due' | 'exhausted';
}

function roundFriendly(n: number): number {
  const rounded = Math.round(n * 10) / 10;
  return Number.isInteger(rounded) ? rounded : rounded;
}

export function formatShortDate(date: Date): string {
  return date.toLocaleDateString('en-IN', {
    month: 'short',
    day: 'numeric',
  });
}

export function computeRefillForecast(
  params: {
    stockUnitsRemaining: number | null | undefined;
    packSizeUnits?: number | null | undefined;
    unitsPerDose?: number | null | undefined;
    reminderTimes: string[];
    refillAlertDaysBefore?: number | null | undefined;
    stockUpdatedAt?: string | Date | null | undefined;
  },
  now: Date = new Date()
): RefillForecast {
  const dosesPerDay = Math.max(1, Array.isArray(params.reminderTimes) ? params.reminderTimes.length : 1);
  const unitsPerDose =
    typeof params.unitsPerDose === 'number' && Number.isFinite(params.unitsPerDose) && params.unitsPerDose >= 0.25
      ? params.unitsPerDose
      : 1;
  const dailyUnits = Math.round(dosesPerDay * unitsPerDose * 100) / 100;
  const alertThresholdDays =
    typeof params.refillAlertDaysBefore === 'number' &&
    Number.isFinite(params.refillAlertDaysBefore) &&
    params.refillAlertDaysBefore >= 1
      ? Math.round(params.refillAlertDaysBefore)
      : 3;
  const packSizeUnits =
    typeof params.packSizeUnits === 'number' && Number.isFinite(params.packSizeUnits) && params.packSizeUnits >= 1
      ? params.packSizeUnits
      : null;

  if (
    params.stockUnitsRemaining === null ||
    params.stockUnitsRemaining === undefined ||
    !Number.isFinite(params.stockUnitsRemaining)
  ) {
    return {
      isTracked: false,
      dailyUnits,
      unitsPerDose,
      dosesPerDay,
      estimatedUnitsRemaining: 0,
      packSizeUnits,
      percentRemaining: null,
      daysRemaining: null,
      daysRemainingLabel: 'Untracked',
      estimatedRunoutDate: null,
      runoutDateLabel: null,
      alertThresholdDays,
      alertTriggerDate: null,
      alertDateLabel: null,
      status: 'untracked',
    };
  }

  let baseTimestamp = now.getTime();
  if (params.stockUpdatedAt) {
    const parsed = params.stockUpdatedAt instanceof Date ? params.stockUpdatedAt : new Date(params.stockUpdatedAt);
    if (!Number.isNaN(parsed.getTime())) {
      baseTimestamp = parsed.getTime();
    }
  }

  const elapsedDays = Math.max(0, (now.getTime() - baseTimestamp) / 86_400_000);
  const estimatedUnitsRemaining = roundFriendly(
    Math.max(0, params.stockUnitsRemaining - elapsedDays * dailyUnits)
  );
  const daysRemainingExact = Math.max(0, estimatedUnitsRemaining / dailyUnits);
  const daysRemaining = Math.round(daysRemainingExact * 10) / 10;

  const estimatedRunoutDate = new Date(now.getTime() + daysRemainingExact * 86_400_000);
  const alertTriggerDate = new Date(
    estimatedRunoutDate.getTime() - alertThresholdDays * 86_400_000
  );

  const denominator =
    packSizeUnits && packSizeUnits >= estimatedUnitsRemaining
      ? packSizeUnits
      : Math.max(estimatedUnitsRemaining, 1);
  const percentRemaining = Math.max(
    0,
    Math.min(100, Math.round((estimatedUnitsRemaining / denominator) * 100))
  );

  let status: RefillForecast['status'] = 'healthy';
  let daysRemainingLabel = `${daysRemaining} ${daysRemaining === 1 ? 'day' : 'days'} left`;

  if (estimatedUnitsRemaining <= 0) {
    status = 'exhausted';
    daysRemainingLabel = 'Out of stock';
  } else if (daysRemainingExact <= alertThresholdDays) {
    status = 'refill_due';
    if (daysRemainingExact < 1) {
      daysRemainingLabel = '< 1 day left';
    }
  }

  return {
    isTracked: true,
    dailyUnits,
    unitsPerDose,
    dosesPerDay,
    estimatedUnitsRemaining,
    packSizeUnits,
    percentRemaining,
    daysRemaining,
    daysRemainingLabel,
    estimatedRunoutDate,
    runoutDateLabel: formatShortDate(estimatedRunoutDate),
    alertThresholdDays,
    alertTriggerDate,
    alertDateLabel: formatShortDate(alertTriggerDate),
    status,
  };
}

export function triggerMedicationBrowserNotification(params: {
  reminder: MedicationReminderRecord;
  scheduledTime24: string;
  prescriptionTitle?: string | null;
  patientName?: string | null;
  isTest?: boolean;
}): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const { reminder, scheduledTime24, prescriptionTitle, patientName, isTest } = params;
  const safeIcon = safeMedicinePhotoSrc(reminder.boxPhotoUri);
  const titlePrefix = isTest ? 'Test Medication Alert: ' : 'Medication Time: ';
  const bodyParts = [
    reminder.dosageInstructions || 'Take scheduled dose as prescribed.',
    `Scheduled: ${formatTime24To12(scheduledTime24)}`,
  ];
  if (patientName) bodyParts.push(`Patient: ${patientName}`);
  if (prescriptionTitle) bodyParts.push(`Rx: ${prescriptionTitle}`);

  try {
    new Notification(`${titlePrefix}${reminder.medicationName}`, {
      body: bodyParts.join(' · '),
      icon: safeIcon || undefined,
      tag: isTest
        ? `karncare-med-test-${reminder.id}-${Date.now()}`
        : `karncare-med-${reminder.id}-${getTodayDateKey()}-${scheduledTime24}`,
      requireInteraction: false,
    });
    return true;
  } catch {
    return false;
  }
}

export function triggerRefillBrowserNotification(params: {
  reminder: MedicationReminderRecord;
  forecast: RefillForecast;
  prescriptionTitle?: string | null;
  patientName?: string | null;
  isTest?: boolean;
}): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const { reminder, forecast, prescriptionTitle, patientName, isTest } = params;
  if (!forecast.isTracked) return false;

  const safeIcon = safeMedicinePhotoSrc(reminder.boxPhotoUri);
  const title =
    forecast.status === 'exhausted'
      ? `${isTest ? 'Test ' : ''}Out of Stock: ${reminder.medicationName}`
      : `${isTest ? 'Test ' : ''}Refill Needed Soon: ${reminder.medicationName}`;

  const bodyParts = [
    `${forecast.estimatedUnitsRemaining} units left (${forecast.daysRemainingLabel})`,
    `Usage: ${forecast.dailyUnits}/day`,
  ];
  if (forecast.runoutDateLabel && forecast.status !== 'exhausted') {
    bodyParts.push(`Runs out ${forecast.runoutDateLabel}`);
  }
  if (patientName) bodyParts.push(`Patient: ${patientName}`);
  if (prescriptionTitle) bodyParts.push(`Rx: ${prescriptionTitle}`);

  try {
    new Notification(title, {
      body: bodyParts.join(' · '),
      icon: safeIcon || undefined,
      tag: isTest
        ? `karncare-refill-test-${reminder.id}-${Date.now()}`
        : `karncare-refill-${reminder.id}-${getTodayDateKey()}`,
      requireInteraction: false,
    });
    return true;
  } catch {
    return false;
  }
}

export function checkDueMedicationAlerts(params: {
  reminders: MedicationReminderRecord[];
  prescriptionTitleById: Map<string, string>;
  patientNameById: Map<string, string>;
  now?: Date;
}): number {
  if (typeof window === 'undefined' || !('Notification' in window)) return 0;
  if (Notification.permission !== 'granted') return 0;

  const now = params.now ?? new Date();
  const todayKey = getTodayDateKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const fired = getFiredMedicationAlertKeys();
  let triggeredCount = 0;

  for (const rem of params.reminders) {
    if (!rem.isActive) continue;
    for (const slot of rem.reminderTimes) {
      const m = slot.match(/^(\d{2}):(\d{2})$/);
      if (!m) continue;
      const slotMinutes = Number(m[1]) * 60 + Number(m[2]);
      // Trigger during the scheduled minute or up to 1 minute late if timer ticked slightly past :00
      if (nowMinutes < slotMinutes || nowMinutes > slotMinutes + 1) continue;

      const alertKey = `${rem.id}:${todayKey}:${slot}`;
      if (fired.has(alertKey)) continue;

      const sent = triggerMedicationBrowserNotification({
        reminder: rem,
        scheduledTime24: slot,
        prescriptionTitle: rem.medicalRecordId
          ? params.prescriptionTitleById.get(rem.medicalRecordId) ?? null
          : null,
        patientName: rem.patientId
          ? params.patientNameById.get(rem.patientId) ?? null
          : null,
      });

      if (sent) {
        markMedicationAlertFired(alertKey);
        triggeredCount += 1;
      }
    }
  }

  return triggeredCount;
}

export function checkDueRefillAlerts(params: {
  reminders: MedicationReminderRecord[];
  prescriptionTitleById: Map<string, string>;
  patientNameById: Map<string, string>;
  now?: Date;
}): number {
  if (typeof window === 'undefined' || !('Notification' in window)) return 0;
  if (Notification.permission !== 'granted') return 0;

  const now = params.now ?? new Date();
  const todayKey = getTodayDateKey(now);
  const fired = getFiredMedicationAlertKeys();
  let triggeredCount = 0;

  for (const rem of params.reminders) {
    if (!rem.isActive) continue;
    const forecast = computeRefillForecast(rem, now);
    if (forecast.status !== 'refill_due' && forecast.status !== 'exhausted') continue;

    const alertKey = `refill:${rem.id}:${todayKey}:${forecast.status}`;
    if (fired.has(alertKey)) continue;

    const sent = triggerRefillBrowserNotification({
      reminder: rem,
      forecast,
      prescriptionTitle: rem.medicalRecordId
        ? params.prescriptionTitleById.get(rem.medicalRecordId) ?? null
        : null,
      patientName: rem.patientId
        ? params.patientNameById.get(rem.patientId) ?? null
        : null,
    });

    if (sent) {
      markMedicationAlertFired(alertKey);
      triggeredCount += 1;
    }
  }

  return triggeredCount;
}
