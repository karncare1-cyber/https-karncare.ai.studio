import type {
  MarketplaceProvider,
  MarketplaceService,
  MarketplaceStaff,
} from '../types/karncare.ts';

export const VISIT_ALERT_WINDOW_MS = 2 * 60 * 60 * 1000; // 2 hours

const NOTIFIED_STORAGE_KEY = 'karncare_visit_notified_v1';
const DISMISSED_STORAGE_KEY = 'karncare_visit_dismissed_v1';

export interface UpcomingVisitAlert {
  bookingId: string;
  bookingCode: string;
  scheduledStart: string;
  msUntilStart: number;
  minutesRemaining: number;
  countdownLabel: string;
  visitTitle: string;
  clinicianOrProvider: string;
  locality: string;
  address: string;
  customerOtp: string;
  status: string;
}

export function formatVisitCountdown(msUntilStart: number): string {
  const totalMinutes = Math.max(0, Math.round(msUntilStart / 60_000));
  if (totalMinutes <= 1) return 'under 1 min';
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins} min${mins === 1 ? '' : 's'}`;
  if (mins === 0) return `${hours} hr${hours === 1 ? '' : 's'}`;
  return `${hours}h ${mins}m`;
}

export function computeUpcomingVisitAlerts(
  bookings: any[],
  staffList: MarketplaceStaff[],
  providerList: MarketplaceProvider[],
  serviceList: MarketplaceService[],
  nowMs: number = Date.now()
): UpcomingVisitAlert[] {
  if (!Array.isArray(bookings) || bookings.length === 0) return [];

  const upcoming: UpcomingVisitAlert[] = [];

  for (const b of bookings) {
    if (!b || !b.scheduledStart) continue;
    if (['completed', 'cancelled', 'disputed', 'active_duty'].includes(b.status)) {
      continue;
    }

    const startMs = new Date(b.scheduledStart).getTime();
    if (!Number.isFinite(startMs)) continue;

    const msUntilStart = startMs - nowMs;
    if (msUntilStart <= 0 || msUntilStart > VISIT_ALERT_WINDOW_MS) {
      continue;
    }

    const staff = b.assignedStaffId
      ? staffList.find((s) => s.id === b.assignedStaffId)
      : undefined;
    const provider = b.providerId
      ? providerList.find((p) => p.id === b.providerId)
      : undefined;
    const service = b.serviceId
      ? serviceList.find((s) => s.id === b.serviceId)
      : undefined;

    const visitTitle =
      service?.title ||
      (b.bookingType === 'one_time_visit'
        ? 'Scheduled Clinical Home Visit'
        : b.is24HourDuty
          ? '24-Hour Continuous Nursing Duty'
          : b.shiftDurationHours
            ? `${b.shiftDurationHours}-Hour Home Care Shift`
            : 'Scheduled Healthcare Visit');

    const clinicianOrProvider = staff
      ? `${staff.fullName} (${staff.staffCode})`
      : provider
        ? `${provider.name} (${provider.providerCode})`
        : 'Verified Karncare Responder';

    upcoming.push({
      bookingId: String(b.id),
      bookingCode: String(b.bookingCode || ''),
      scheduledStart: new Date(startMs).toISOString(),
      msUntilStart,
      minutesRemaining: Math.max(1, Math.round(msUntilStart / 60_000)),
      countdownLabel: formatVisitCountdown(msUntilStart),
      visitTitle,
      clinicianOrProvider,
      locality: String(b.locality || 'Bengaluru'),
      address: String(b.address || ''),
      customerOtp: String(b.customerOtp || ''),
      status: String(b.status || 'confirmed'),
    });
  }

  return upcoming.sort((a, b) => a.msUntilStart - b.msUntilStart);
}

export function getNotifiedVisitIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(NOTIFIED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function markVisitNotified(bookingId: string): void {
  try {
    const existing = getNotifiedVisitIds();
    existing.add(bookingId);
    window.localStorage.setItem(NOTIFIED_STORAGE_KEY, JSON.stringify(Array.from(existing)));
  } catch {
    // Ignore storage quota restrictions
  }
}

export function getDismissedVisitAlertIds(): Set<string> {
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function dismissVisitAlertId(bookingId: string): void {
  try {
    const existing = getDismissedVisitAlertIds();
    existing.add(bookingId);
    window.sessionStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify(Array.from(existing)));
  } catch {
    // Ignore storage restrictions
  }
}

export function triggerLocalVisitNotification(alert: UpcomingVisitAlert): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const localTime = new Date(alert.scheduledStart).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });

  try {
    new Notification(`Upcoming Care Visit in ${alert.countdownLabel}`, {
      body: `${alert.visitTitle} with ${alert.clinicianOrProvider} at ${localTime} (${alert.locality}). Attendance OTP: ${alert.customerOtp}`,
      tag: `karncare-visit-${alert.bookingId}`,
    });
    markVisitNotified(alert.bookingId);
    return true;
  } catch {
    return false;
  }
}
