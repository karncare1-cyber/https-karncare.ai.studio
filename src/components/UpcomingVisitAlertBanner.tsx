import React, { useEffect, useMemo, useState } from 'react';
import { BellRing, ChevronDown, ChevronUp, Clock, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  computeUpcomingVisitAlerts,
  dismissVisitAlertId,
  getDismissedVisitAlertIds,
  getNotifiedVisitIds,
  triggerLocalVisitNotification,
} from '../utils/visit-reminders.ts';

interface UpcomingVisitAlertBannerProps {
  onOpenScheduleView: (role: string) => void;
}

export const UpcomingVisitAlertBanner: React.FC<UpcomingVisitAlertBannerProps> = ({
  onOpenScheduleView,
}) => {
  const { firebaseUser, workspace, marketplace } = useAuth();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() =>
    typeof window !== 'undefined' ? getDismissedVisitAlertIds() : new Set()
  );
  const [expanded, setExpanded] = useState(false);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  // Refresh remaining countdown every 30 seconds
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const upcomingAlerts = useMemo(() => {
    if (!firebaseUser || !workspace?.bookings) return [];
    return computeUpcomingVisitAlerts(
      workspace.bookings,
      marketplace.staff,
      marketplace.providers,
      marketplace.services,
      nowMs
    );
  }, [firebaseUser, workspace?.bookings, marketplace.staff, marketplace.providers, marketplace.services, nowMs]);

  const visibleAlerts = useMemo(
    () => upcomingAlerts.filter((a) => !dismissedIds.has(a.bookingId)),
    [upcomingAlerts, dismissedIds]
  );

  // Dispatch local browser notification once per upcoming visit when permission is granted
  useEffect(() => {
    if (notifPermission !== 'granted' || upcomingAlerts.length === 0) return;
    const alreadyNotified = getNotifiedVisitIds();
    for (const alert of upcomingAlerts) {
      if (!alreadyNotified.has(alert.bookingId)) {
        triggerLocalVisitNotification(alert);
      }
    }
  }, [notifPermission, upcomingAlerts]);

  if (!firebaseUser || visibleAlerts.length === 0) {
    return null;
  }

  const primaryAlert = visibleAlerts[0];
  const secondaryAlerts = visibleAlerts.slice(1);
  const userRole = workspace?.currentUser?.role || 'customer';

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
      if (result === 'granted') {
        for (const alert of visibleAlerts) {
          triggerLocalVisitNotification(alert);
        }
      }
    } catch {
      // Ignore permission prompt errors
    }
  };

  const handleDismiss = (bookingId: string) => {
    dismissVisitAlertId(bookingId);
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(bookingId);
      return next;
    });
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-amber-300 bg-amber-50"
    >
      <div className="mx-auto max-w-7xl px-6 py-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                <span className="tabular-nums text-amber-950">
                  Upcoming Healthcare Visit in {primaryAlert.countdownLabel}
                </span>
                <span aria-hidden="true" className="text-amber-700">·</span>
                <span className="font-mono text-slate-800 tabular-nums">
                  {primaryAlert.bookingCode}
                </span>
                <span aria-hidden="true" className="text-amber-700">·</span>
                <span className="inline-flex items-center gap-1 font-mono text-slate-800 tabular-nums">
                  <Clock className="h-3 w-3 text-amber-800" />
                  {new Date(primaryAlert.scheduledStart).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
              <div className="mt-0.5 text-slate-700">
                <span>{primaryAlert.visitTitle}</span>
                <span aria-hidden="true" className="mx-1.5 text-slate-400">·</span>
                <span>{primaryAlert.clinicianOrProvider}</span>
                <span aria-hidden="true" className="mx-1.5 text-slate-400">·</span>
                <span>{primaryAlert.locality}</span>
                {primaryAlert.customerOtp && (
                  <>
                    <span aria-hidden="true" className="mx-1.5 text-slate-400">·</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      Arrival OTP: {primaryAlert.customerOtp}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={handleEnableBrowserAlerts}
                className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 font-medium text-amber-950 hover:bg-amber-100 whitespace-nowrap shrink-0"
              >
                Enable Desktop Alerts
              </button>
            )}
            {notifPermission === 'granted' && (
              <span className="text-[11px] font-medium text-emerald-800 whitespace-nowrap">
                Desktop Alerts Active
              </span>
            )}
            {secondaryAlerts.length > 0 && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-medium text-slate-800 hover:bg-amber-100 whitespace-nowrap shrink-0 tabular-nums"
              >
                +{secondaryAlerts.length} More
                {expanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenScheduleView(userRole)}
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              View Visit
            </button>
            <button
              type="button"
              onClick={() => handleDismiss(primaryAlert.bookingId)}
              aria-label={`Dismiss reminder for ${primaryAlert.bookingCode}`}
              className="rounded-lg border border-amber-300 bg-white p-1.5 text-slate-600 hover:bg-amber-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {expanded && secondaryAlerts.length > 0 && (
          <div className="mt-3 divide-y divide-amber-200 border-t border-amber-200 pt-2">
            {secondaryAlerts.map((alert) => (
              <div
                key={alert.bookingId}
                className="flex flex-wrap items-center justify-between gap-3 py-2"
              >
                <div className="text-slate-800 tabular-nums">
                  <span className="font-semibold text-amber-950">In {alert.countdownLabel}</span>
                  <span aria-hidden="true" className="mx-1.5 text-amber-700">·</span>
                  <span className="font-mono">{alert.bookingCode}</span>
                  <span aria-hidden="true" className="mx-1.5 text-amber-700">·</span>
                  <span>{alert.visitTitle}</span>
                  <span aria-hidden="true" className="mx-1.5 text-amber-700">·</span>
                  <span>{alert.clinicianOrProvider}</span>
                  <span aria-hidden="true" className="mx-1.5 text-amber-700">·</span>
                  <span className="font-mono">
                    {new Date(alert.scheduledStart).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDismiss(alert.bookingId)}
                  className="text-[11px] font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
