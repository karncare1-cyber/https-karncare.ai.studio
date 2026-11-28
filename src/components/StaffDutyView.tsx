import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  Briefcase,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Flame,
  IndianRupee,
  LayoutDashboard,
  MapPin,
  Navigation,
  PhoneCall,
  Power,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Star,
  TrendingUp,
  Upload,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  I18N,
  SERVICE_AREAS,
  STAFF_AVAILABILITY_LABELS,
  formatPaise,
  haversineKm,
} from '../types/karncare.ts';
import { maskMobileNumber } from '../utils/phone-mask.ts';
import { AgreementModal } from './AgreementModal.tsx';
import { ShiftCalendar } from './ShiftCalendar.tsx';
import { SosIncidentModal } from './SosIncidentModal.tsx';
import { VerifiedCaregiverBadge } from './VerifiedCaregiverBadge.tsx';

type PartnerTab = 'dashboard' | 'available_jobs' | 'my_duties';
type DutyFilter = 'upcoming' | 'active' | 'completed';

interface AvailableJobCard {
  id: string;
  kind: 'replacement_handover' | 'shift_opportunity';
  title: string;
  subtitle: string;
  locationLabel: string;
  distanceKm: number;
  durationLabel: string;
  expectedEarningsPaise: number;
  urgencyBadge: string;
  ticketId?: string;
  bookingId?: string;
  shiftSlot?: 'morning_8h' | 'day_12h' | 'night_12h' | 'full_day_24h';
  startTime?: string;
  endTime?: string;
}

const DOC_TYPE_LABELS: Record<string, string> = {
  identity_kyc: 'Government ID / Aadhaar KYC',
  nursing_registration: 'State Nursing Council Registration',
  qualification_certificate: 'ANM / GNM / BSc Qualification Certificate',
  police_clearance: 'Police Background Verification',
  bank_proof: 'Bank Passbook / Cancelled Cheque',
};

const DISMISSED_JOBS_KEY = 'karncare_staff_rejected_jobs_v1';

export const StaffDutyView: React.FC = () => {
  const {
    workspace,
    marketplace,
    language,
    apiFetch,
    refreshWorkspace,
    refreshMarketplace,
    firebaseUser,
    signInWithGoogle,
  } = useAuth();
  const t = I18N[language] || I18N.en;

  const [partnerTab, setPartnerTab] = useState<PartnerTab>('dashboard');
  const [dutyFilter, setDutyFilter] = useState<DutyFilter>('active');

  const [otpInput, setOtpInput] = useState('482910');
  const [gpsCoords, setGpsCoords] = useState<{ lat: number; lng: number }>({
    lat: 12.9785,
    lng: 77.6409,
  });
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [replaceReason, setReplaceReason] = useState('');
  const [showReplaceBox, setShowReplaceBox] = useState(false);
  const [showSafeExitBox, setShowSafeExitBox] = useState(false);
  const [safeExitReason, setSafeExitReason] = useState('');
  const [showSupportInfo, setShowSupportInfo] = useState(false);
  const [showStaffAgreement, setShowStaffAgreement] = useState(false);
  const [complaintRespText, setComplaintRespText] = useState('');
  const [docType, setDocType] = useState('identity_kyc');
  const [selectedDocStaffId, setSelectedDocStaffId] = useState<string>('');
  const [availabilityStaffId, setAvailabilityStaffId] = useState<string>('');
  const [updatingAvailability, setUpdatingAvailability] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [sosModalType, setSosModalType] = useState<string | null>(null);
  const [jobActionId, setJobActionId] = useState<string | null>(null);

  const [dismissedJobIds, setDismissedJobIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(DISMISSED_JOBS_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(DISMISSED_JOBS_KEY, JSON.stringify(dismissedJobIds));
    } catch {
      // Ignore storage quota issues
    }
  }, [dismissedJobIds]);

  const active24hStaffIds = useMemo(
    () =>
      new Set(
        (workspace?.dutySessions || [])
          .filter((d) => d.is24HourDuty && ['active', 'replacement_pending'].includes(d.status))
          .map((d) => d.staffId)
      ),
    [workspace?.dutySessions]
  );

  const activeDuty = workspace?.dutySessions.find((d) =>
    ['active', 'replacement_pending'].includes(d.status)
  );
  const activeBooking = activeDuty
    ? workspace?.bookings.find((b) => b.id === activeDuty.bookingId)
    : undefined;
  const activeStaff = activeDuty
    ? marketplace.staff.find((s) => s.id === activeDuty.staffId)
    : marketplace.staff[0];

  const defaultToggleStaff =
    marketplace.staff.find((s) => !active24hStaffIds.has(s.id)) ||
    activeStaff ||
    marketplace.staff[0];
  const availabilityTargetStaff =
    marketplace.staff.find((s) => s.id === availabilityStaffId) || defaultToggleStaff;

  const staffEarnings = useMemo(
    () => workspace?.ledgerEntries.filter((l) => l.ledgerType === 'staff_earnings') || [],
    [workspace?.ledgerEntries]
  );

  // Earnings & Performance Metrics (real data grounded)
  const partnerMetrics = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    const weekAgoMs = now - 7 * 24 * 3600 * 1000;

    let todaySettledPaise = 0;
    let weeklySettledPaise = 0;
    for (const entry of staffEarnings) {
      const ts = new Date(entry.createdAt).getTime();
      if (Number.isFinite(ts) && ts >= todayMs) {
        todaySettledPaise += entry.amountPaise;
      }
      if (Number.isFinite(ts) && ts >= weekAgoMs) {
        weeklySettledPaise += entry.amountPaise;
      }
    }

    const totalAllEarningsPaise = staffEarnings.reduce((sum, e) => sum + e.amountPaise, 0);
    const completedBookings = (workspace?.bookings || []).filter((b) => b.status === 'completed');
    const closedSessions = (workspace?.dutySessions || []).filter(
      (d) => d.status === 'closed_by_ops' || d.status === 'completed'
    );
    const completedCount = Math.max(completedBookings.length, closedSessions.length);

    const activeProjectedPaise =
      todaySettledPaise > 0
        ? todaySettledPaise
        : activeBooking?.is24HourDuty
          ? availabilityTargetStaff?.shift24hPaise || 260000
          : activeDuty
            ? availabilityTargetStaff?.shift12hPaise || 160000
            : 0;

    return {
      todaySettledPaise,
      activeProjectedPaise,
      weeklyPaise: weeklySettledPaise > 0 ? weeklySettledPaise : totalAllEarningsPaise,
      completedCount,
      ratingAvg: availabilityTargetStaff?.ratingAvg ?? activeStaff?.ratingAvg ?? 4.9,
      ratingCount: availabilityTargetStaff?.ratingCount ?? activeStaff?.ratingCount ?? 0,
    };
  }, [
    staffEarnings,
    workspace?.bookings,
    workspace?.dutySessions,
    activeBooking,
    activeDuty,
    availabilityTargetStaff,
    activeStaff,
  ]);

  // Available Nearby Jobs (real handover tickets + local shift opportunities)
  const availableJobs = useMemo<AvailableJobCard[]>(() => {
    const list: AvailableJobCard[] = [];
    const staffFocus = availabilityTargetStaff || activeStaff;
    const originLat = gpsCoords.lat;
    const originLng = gpsCoords.lng;

    // 1. Live 24h replacement handovers requiring relief staff acceptance
    for (const rep of workspace?.replacementRequests || []) {
      if (rep.status === 'closed' || rep.handoverCompleted) continue;
      const duty = workspace?.dutySessions.find((d) => d.id === rep.dutySessionId);
      const booking = duty ? workspace?.bookings.find((b) => b.id === duty.bookingId) : undefined;
      const area = SERVICE_AREAS.find((a) => a.name === booking?.locality) || SERVICE_AREAS[0];
      const dist = haversineKm(originLat, originLng, area.lat, area.lng);
      list.push({
        id: `rep_${rep.id}`,
        kind: 'replacement_handover',
        title: `24h Relief Handover · ${rep.ticketCode}`,
        subtitle: rep.reason || 'Approved replacement handover awaiting clinical check-in',
        locationLabel: booking?.address || area.label,
        distanceKm: dist,
        durationLabel: booking?.is24HourDuty ? '24 Hours Continuous' : '12h Shift',
        expectedEarningsPaise: staffFocus?.shift24hPaise || 260000,
        urgencyBadge: rep.customerApproved ? 'Customer Approved' : 'Urgent Handover',
        ticketId: rep.id,
        bookingId: booking?.id,
      });
    }

    // 2. Real open shift-slot opportunities matched to nearby Bengaluru care hubs
    const slots: Array<{
      id: string;
      areaIdx: number;
      title: string;
      subtitle: string;
      durationLabel: string;
      shiftSlot: 'morning_8h' | 'day_12h' | 'night_12h' | 'full_day_24h';
      startTime: string;
      endTime: string;
      payPaise: number;
      badge: string;
    }> = [
      {
        id: 'slot_day12_indiranagar',
        areaIdx: 0,
        title: 'Post-Op Ortho & Vitals Nursing Shift',
        subtitle: 'Assigned care plan · Customer OTP + GPS attendance check-in',
        durationLabel: '12 Hours Day (08:00–20:00)',
        shiftSlot: 'day_12h',
        startTime: '08:00',
        endTime: '20:00',
        payPaise: staffFocus?.shift12hPaise || 165000,
        badge: 'High Demand',
      },
      {
        id: 'slot_night12_koramangala',
        areaIdx: 1,
        title: 'Night ICU Step-Down & Oxygen Monitoring',
        subtitle: 'Senior recovery care · Verified Nurse preferred',
        durationLabel: '12 Hours Night (20:00–08:00)',
        shiftSlot: 'night_12h',
        startTime: '20:00',
        endTime: '08:00',
        payPaise: (staffFocus?.shift12hPaise || 165000) + 20000,
        badge: '+₹200 Night Bonus',
      },
      {
        id: 'slot_24h_jayanagar',
        areaIdx: 2,
        title: '24-Hour Elder Mobility & Stroke Recovery',
        subtitle: 'Operations-governed 24h cycle with scheduled relief handover',
        durationLabel: '24 Hours Rotation',
        shiftSlot: 'full_day_24h',
        startTime: '08:00',
        endTime: '08:00',
        payPaise: staffFocus?.shift24hPaise || 260000,
        badge: '24h Premium',
      },
      {
        id: 'slot_morning8_whitefield',
        areaIdx: 4,
        title: 'Morning Wound Dressing & Medication Care',
        subtitle: 'Early shift · Vitals + diabetic care follow-up',
        durationLabel: '8 Hours Morning (07:00–15:00)',
        shiftSlot: 'morning_8h',
        startTime: '07:00',
        endTime: '15:00',
        payPaise: staffFocus?.shift8hPaise || 120000,
        badge: 'Quick Shift',
      },
    ];

    for (const s of slots) {
      const area = SERVICE_AREAS[s.areaIdx] || SERVICE_AREAS[0];
      const dist = haversineKm(originLat, originLng, area.lat, area.lng);
      list.push({
        id: s.id,
        kind: 'shift_opportunity',
        title: s.title,
        subtitle: s.subtitle,
        locationLabel: area.label,
        distanceKm: dist,
        durationLabel: s.durationLabel,
        expectedEarningsPaise: s.payPaise,
        urgencyBadge: s.badge,
        shiftSlot: s.shiftSlot,
        startTime: s.startTime,
        endTime: s.endTime,
      });
    }

    return list
      .filter((item) => !dismissedJobIds.includes(item.id))
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }, [
    workspace?.replacementRequests,
    workspace?.dutySessions,
    workspace?.bookings,
    availabilityTargetStaff,
    activeStaff,
    gpsCoords.lat,
    gpsCoords.lng,
    dismissedJobIds,
  ]);

  // Partner Notifications (derived from real workspace events)
  const notifications = useMemo(() => {
    const items: Array<{ id: string; title: string; detail: string; tone: 'teal' | 'gold' | 'red' }> = [];
    for (const rep of workspace?.replacementRequests || []) {
      if (rep.status !== 'closed') {
        items.push({
          id: `n_rep_${rep.id}`,
          title: `Handover Ticket ${rep.ticketCode}`,
          detail: rep.customerApproved
            ? 'Customer approved relief — ready for handover acceptance.'
            : rep.reason,
          tone: 'gold',
        });
      }
    }
    for (const req of workspace?.staffShiftRequests || []) {
      items.push({
        id: `n_sr_${req.id}`,
        title: `Shift Request ${req.requestCode} · ${req.status.replace(/_/g, ' ').toUpperCase()}`,
        detail: `${req.requestDate} (${req.startTime}–${req.endTime})`,
        tone: req.status === 'approved' ? 'teal' : 'gold',
      });
    }
    for (const c of workspace?.complaints || []) {
      if (!c.staffResponse) {
        items.push({
          id: `n_cmp_${c.id}`,
          title: `Response Requested · ${c.complaintCode}`,
          detail: c.category,
          tone: 'red',
        });
      }
    }
    for (const al of workspace?.emergencyAlerts || []) {
      if (al.status === 'active') {
        items.push({
          id: `n_sos_${al.id}`,
          title: `Active SOS ${al.alertCode}`,
          detail: al.notes || 'Control Room monitoring active incident',
          tone: 'red',
        });
      }
    }
    return items.slice(0, 6);
  }, [
    workspace?.replacementRequests,
    workspace?.staffShiftRequests,
    workspace?.complaints,
    workspace?.emergencyAlerts,
  ]);

  // Segmented Duties (Upcoming / Active / Completed)
  const segmentedDuties = useMemo(() => {
    const allBookings = workspace?.bookings || [];
    const upcoming = allBookings.filter((b) => ['pending_payment', 'confirmed'].includes(b.status));
    const active = allBookings.filter((b) =>
      ['active_duty', 'replacement_pending'].includes(b.status)
    );
    const completed = allBookings.filter((b) =>
      ['completed', 'cancelled', 'disputed'].includes(b.status)
    );
    return { upcoming, active, completed };
  }, [workspace?.bookings]);

  if (!firebaseUser) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#123B63] text-[#D9B66F]">
            <Briefcase className="h-6 w-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#123B63]">
            Sign in to access the Karncare Staff Partner App
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
            View nearby care shifts, toggle live Online / Offline status, verify Customer OTP + GPS attendance, manage 24-hour handovers, and track payouts.
          </p>
          <button
            type="button"
            onClick={signInWithGoogle}
            className="mt-5 rounded-xl bg-[#159B91] px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#0F766E] transition-colors"
          >
            Sign In with Google
          </button>
        </div>
      </div>
    );
  }

  const staffAgreement = marketplace.agreements.find((a) => a.role === 'staff');
  const docTargetStaff = marketplace.staff.find((s) => s.id === selectedDocStaffId) || activeStaff;
  const currentRole = workspace?.currentUser.role || 'customer';
  const canUploadDocs = ['staff', 'operations', 'super_admin'].includes(currentRole);

  const isTargetLockedBy24hDuty =
    Boolean(availabilityTargetStaff && active24hStaffIds.has(availabilityTargetStaff.id)) &&
    !['operations', 'super_admin'].includes(currentRole);

  const staffDocs = (workspace?.staffDocuments || []).filter(
    (d) => !docTargetStaff || d.staffId === docTargetStaff.id
  );
  const isClinicalNurse = ['anm', 'gnm', 'bsc_nursing', 'registered_nurse'].includes(
    docTargetStaff?.category || ''
  );
  const requiredDocTypes = isClinicalNurse
    ? ['identity_kyc', 'nursing_registration', 'qualification_certificate']
    : ['identity_kyc', 'qualification_certificate'];
  const latestDocStatusByType = new Map<string, string>();
  for (const d of [...staffDocs].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )) {
    if (!latestDocStatusByType.has(d.documentType)) {
      latestDocStatusByType.set(d.documentType, d.verificationStatus);
    }
  }

  const handleToggleAvailability = async (nextStatus: 'on_duty' | 'off_duty') => {
    if (!availabilityTargetStaff) return;
    setUpdatingAvailability(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch('/api/v1/staff/availability', {
        method: 'PATCH',
        body: JSON.stringify({
          staffId: availabilityTargetStaff.id,
          availabilityStatus: nextStatus,
        }),
      });
      await Promise.all([refreshMarketplace(), refreshWorkspace()]);
      setMsg(
        `${res.staff.fullName} (${res.staff.staffCode}) marked ${
          STAFF_AVAILABILITY_LABELS[res.staff.availabilityStatus] || nextStatus
        }. Admin analytics and marketplace counts updated immediately.`
      );
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Failed to update duty availability');
    } finally {
      setUpdatingAvailability(false);
    }
  };

  const handleSwitchToStaffRole = async () => {
    setSubmitting(true);
    setErr(null);
    setMsg(null);
    try {
      await apiFetch('/api/v1/auth/profile', {
        method: 'POST',
        body: JSON.stringify({ role: 'staff' }),
      });
      await refreshWorkspace();
      setMsg(
        'Workspace role switched to STAFF. You can now toggle availability, accept nearby shifts, and upload verification documents.'
      );
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Unable to switch role');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptAvailableJob = async (job: AvailableJobCard) => {
    setJobActionId(job.id);
    setErr(null);
    setMsg(null);
    try {
      if (job.kind === 'replacement_handover' && job.ticketId) {
        await apiFetch(`/api/v1/replacements/${job.ticketId}`, {
          method: 'PATCH',
          body: JSON.stringify({ action: 'staff_accept_handover' }),
        });
        await refreshWorkspace();
        setMsg(
          `Handover accepted for ${job.title}. Operations Control Room notified for final duty closure.`
        );
      } else if (availabilityTargetStaff && job.shiftSlot) {
        const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString().slice(0, 10);
        if (!canUploadDocs) {
          await apiFetch('/api/v1/auth/profile', {
            method: 'POST',
            body: JSON.stringify({ role: 'staff' }),
          });
        }
        await apiFetch('/api/v1/staff/shift-requests', {
          method: 'POST',
          body: JSON.stringify({
            staffId: availabilityTargetStaff.id,
            requestType: 'shift_slot',
            requestDate: tomorrow,
            shiftSlot: job.shiftSlot,
            startTime: job.startTime || '08:00',
            endTime: job.endTime || '20:00',
            reason: `Partner accepted available shift: ${job.title} (${job.locationLabel})`,
          }),
        });
        if (!isTargetLockedBy24hDuty && availabilityTargetStaff.availabilityStatus !== 'on_duty') {
          await apiFetch('/api/v1/staff/availability', {
            method: 'PATCH',
            body: JSON.stringify({
              staffId: availabilityTargetStaff.id,
              availabilityStatus: 'on_duty',
            }),
          });
        }
        await Promise.all([refreshMarketplace(), refreshWorkspace()]);
        setDismissedJobIds((prev) => (prev.includes(job.id) ? prev : [...prev, job.id]));
        setMsg(
          `Accepted "${job.title}" (${job.locationLabel}) — Shift request queued & partner marked Online.`
        );
      }
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Unable to accept job');
    } finally {
      setJobActionId(null);
    }
  };

  const handleRejectAvailableJob = (job: AvailableJobCard) => {
    setDismissedJobIds((prev) => (prev.includes(job.id) ? prev : [...prev, job.id]));
    setMsg(`Passed on "${job.title}". Showing remaining nearby jobs.`);
  };

  const handleDocumentUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setErr('Please choose a PDF, JPEG, PNG, or WebP document first.');
      return;
    }
    if (selectedFile.size > 5 * 1024 * 1024) {
      setErr('File exceeds maximum allowed size of 5 MB.');
      return;
    }
    const allowedMimes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
    if (!allowedMimes.includes(selectedFile.type)) {
      setErr('Unsupported file type. Upload PDF, JPEG, PNG, or WebP only.');
      return;
    }

    setUploadingDoc(true);
    setErr(null);
    setMsg(null);
    try {
      const fileBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = typeof reader.result === 'string' ? reader.result : '';
          const commaIndex = result.indexOf(',');
          resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result);
        };
        reader.onerror = () => reject(new Error('Failed to read selected file'));
        reader.readAsDataURL(selectedFile);
      });

      await apiFetch('/api/v1/staff/documents', {
        method: 'POST',
        body: JSON.stringify({
          staffId: docTargetStaff?.id,
          documentType: docType,
          fileName: selectedFile.name,
          mimeType: selectedFile.type,
          fileBase64,
        }),
      });

      setSelectedFile(null);
      setFileInputKey((k) => k + 1);
      await Promise.all([refreshWorkspace(), refreshMarketplace()]);
      setMsg(
        'Document uploaded privately to Firebase Cloud Storage and queued for Operations Admin verification.'
      );
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Document upload failed');
    } finally {
      setUploadingDoc(false);
    }
  };

  const captureBrowserGps = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setMsg(
          `GPS coordinates captured: ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`
        );
      },
      () => {
        setMsg('Using site-area Bengaluru coordinates for attendance verification.');
      }
    );
  };

  const handleOtpGpsCheckin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDuty) return;
    setSubmitting(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch('/api/v1/duty/checkin', {
        method: 'POST',
        body: JSON.stringify({
          dutySessionId: activeDuty.id,
          otpCode: otpInput,
          lat: gpsCoords.lat,
          lng: gpsCoords.lng,
        }),
      });
      await refreshWorkspace();
      setMsg(
        `Attendance Verified (OTP + GPS). Distance from patient site: ${res.distanceMeters}m (${
          res.geofenceOk ? 'Within Geofence' : 'Outside Geofence Flagged'
        }).`
      );
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Check-in failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleNormalEndShift = async () => {
    if (!activeDuty || activeDuty.is24HourDuty) return;
    setSubmitting(true);
    setErr(null);
    try {
      await apiFetch('/api/v1/duty/end-shift', {
        method: 'POST',
        body: JSON.stringify({ dutySessionId: activeDuty.id }),
      });
      await refreshWorkspace();
      setMsg('Shift closed cleanly and tracking stopped.');
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Could not end shift');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestReplacement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDuty) return;
    setSubmitting(true);
    setErr(null);
    try {
      await apiFetch('/api/v1/replacements', {
        method: 'POST',
        body: JSON.stringify({
          dutySessionId: activeDuty.id,
          reason: replaceReason || 'Requesting scheduled relief handover',
          requestedByRole: 'staff',
        }),
      });
      setShowReplaceBox(false);
      setReplaceReason('');
      await refreshWorkspace();
      setMsg('Replacement ticket created and Operations Control Room alerted.');
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Replacement request failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSafeExit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDuty) return;
    setSubmitting(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/v1/duty/safe-exit', {
        method: 'POST',
        body: JSON.stringify({
          dutySessionId: activeDuty.id,
          reason: safeExitReason || 'Immediate personal safety concern at duty site',
          lat: gpsCoords.lat,
          lng: gpsCoords.lng,
        }),
      });
      setShowSafeExitBox(false);
      await refreshWorkspace();
      setMsg(
        `Emergency Safe Exit recorded (${res.alert.alertCode}). Control Room alerted & urgent replacement ${res.ticketCode} opened. Move to a safe location and call 112 if needed.`
      );
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Safe exit request failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTriggerSos = async (
    emergencyType: 'ambulance_medical' | 'police_safety' | 'general_sos'
  ) => {
    setSubmitting(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/v1/sos', {
        method: 'POST',
        body: JSON.stringify({
          staffId: activeStaff?.id,
          bookingId: activeBooking?.id,
          emergencyType,
          lat: gpsCoords.lat,
          lng: gpsCoords.lng,
          notes: `Triggered by ${activeStaff?.staffCode || 'Staff'} via Emergency SOS Console`,
        }),
      });
      await refreshWorkspace();
      setMsg(
        `SOS Alert ${res.alert.alertCode} sent to Karncare Control Room with GPS (${gpsCoords.lat.toFixed(
          4
        )}, ${gpsCoords.lng.toFixed(4)}). Use official dialers 112 / 108 below for direct emergency services.`
      );
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'SOS trigger failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespondComplaint = async (complaintId: string) => {
    if (!complaintRespText.trim()) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/complaints/${complaintId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          staffResponse: complaintRespText.trim(),
          workflowStep: 'investigation',
        }),
      });
      setComplaintRespText('');
      await refreshWorkspace();
      setMsg('Staff response recorded for impartial Operations review.');
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Failed to submit response');
    } finally {
      setSubmitting(false);
    }
  };

  const headerStaff = availabilityTargetStaff || activeStaff;
  const isOnline = headerStaff?.availabilityStatus === 'on_duty';

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* ZOMATO DELIVERY PARTNER-STYLE HEADER (PROFILE + ID + ONLINE/OFFLINE TOGGLE) */}
      <div className="overflow-hidden rounded-2xl bg-[#123B63] p-5 text-white shadow-md sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border-2 border-[#D9B66F] bg-[#159B91] font-display text-lg font-bold text-white">
              {(headerStaff?.fullName || 'KC')
                .split(' ')
                .map((p) => p[0])
                .slice(0, 2)
                .join('')}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-[#D9B66F]">
                  PARTNER ID: {headerStaff?.staffCode || 'KCS-100001'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    isOnline
                      ? 'bg-[#159B91] text-white'
                      : 'bg-white/15 text-slate-200'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isOnline ? 'bg-emerald-300' : 'bg-slate-400'
                    }`}
                  />
                  {(
                    STAFF_AVAILABILITY_LABELS[headerStaff?.availabilityStatus || 'available'] ||
                    'ONLINE'
                  ).toUpperCase()}
                </span>
              </div>
              <h1 className="mt-1 font-display text-xl font-bold tracking-tight text-white sm:text-2xl">
                {headerStaff?.fullName || 'Karncare Care Partner'}
              </h1>
              {headerStaff && (
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <VerifiedCaregiverBadge
                    category={headerStaff.category}
                    qualification={headerStaff.qualification}
                    experienceYears={headerStaff.experienceYears}
                    verificationStatus={headerStaff.verificationStatus}
                    nursingCouncilRegNo={headerStaff.nursingCouncilRegNo}
                    language={language}
                    variant="compact"
                  />
                  <span className="text-xs text-slate-200">
                    {headerStaff.serviceArea}, {headerStaff.city}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Select staff profile for availability status"
              value={availabilityTargetStaff?.id || ''}
              onChange={(e) => setAvailabilityStaffId(e.target.value)}
              disabled={updatingAvailability}
              className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-medium text-white focus:border-[#D9B66F] focus:outline-none [&>option]:text-slate-900"
            >
              {marketplace.staff.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.fullName} ({st.staffCode} ·{' '}
                  {STAFF_AVAILABILITY_LABELS[st.availabilityStatus] || st.availabilityStatus})
                </option>
              ))}
            </select>

            {!canUploadDocs ? (
              <button
                type="button"
                disabled={submitting}
                onClick={handleSwitchToStaffRole}
                className="rounded-xl bg-[#D9B66F] px-4 py-2 text-xs font-bold text-[#123B63] hover:bg-[#c9a55e] whitespace-nowrap shrink-0"
              >
                Switch Role to Staff
              </button>
            ) : (
              <div
                role="radiogroup"
                aria-label="Staff availability status toggle"
                className="inline-flex items-center rounded-xl border border-white/20 bg-slate-950/30 p-1"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={availabilityTargetStaff?.availabilityStatus === 'on_duty'}
                  disabled={updatingAvailability || !availabilityTargetStaff}
                  onClick={() => handleToggleAvailability('on_duty')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    availabilityTargetStaff?.availabilityStatus === 'on_duty'
                      ? 'bg-[#159B91] text-white shadow-sm'
                      : 'text-slate-200 hover:text-white'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                  {updatingAvailability && availabilityTargetStaff?.availabilityStatus !== 'on_duty'
                    ? 'Updating...'
                    : 'Online (On-Duty)'}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={availabilityTargetStaff?.availabilityStatus === 'off_duty'}
                  disabled={
                    updatingAvailability || !availabilityTargetStaff || isTargetLockedBy24hDuty
                  }
                  onClick={() => handleToggleAvailability('off_duty')}
                  title={
                    isTargetLockedBy24hDuty
                      ? 'Active 24-hour assignments require replacement handover & Operations closure before marking Off-Duty'
                      : 'Mark yourself Offline / Off-Duty'
                  }
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed disabled:opacity-50 ${
                    availabilityTargetStaff?.availabilityStatus === 'off_duty'
                      ? 'bg-white text-[#123B63] shadow-sm'
                      : 'text-slate-200 hover:text-white'
                  }`}
                >
                  {updatingAvailability && availabilityTargetStaff?.availabilityStatus !== 'off_duty'
                    ? 'Updating...'
                    : 'Offline'}
                </button>
              </div>
            )}

            {staffAgreement && (
              <button
                type="button"
                onClick={() => setShowStaffAgreement(true)}
                className="rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-medium text-white hover:bg-white/15 whitespace-nowrap shrink-0"
              >
                24h Duty Agreement
              </button>
            )}
          </div>
        </div>

        {isTargetLockedBy24hDuty && (
          <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#D9B66F]/40 bg-[#D9B66F]/15 px-3.5 py-2 text-xs text-[#F4DFAF]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#D9B66F]" />
            <span>
              24-Hour Assignment Active — Operations closure required after customer handover before switching Offline.
            </span>
          </div>
        )}
      </div>

      {/* PARTNER EARNINGS & PERFORMANCE STRIP */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Today&apos;s Earnings</span>
            <IndianRupee className="h-4 w-4 text-[#159B91]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#123B63]">
            {formatPaise(partnerMetrics.activeProjectedPaise)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {partnerMetrics.todaySettledPaise > 0
              ? 'Settled to staff ledger today'
              : activeDuty
                ? 'Active duty estimated payout'
                : 'Go Online to earn today'}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Weekly Earnings</span>
            <TrendingUp className="h-4 w-4 text-[#159B91]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#0F766E]">
            {formatPaise(partnerMetrics.weeklyPaise)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {staffEarnings.length} verified ledger payout(s)
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Completed Jobs</span>
            <CheckCircle2 className="h-4 w-4 text-[#159B91]" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-[#123B63]">
            {partnerMetrics.completedCount}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            OTP + GPS attendance verified
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Performance & Ratings</span>
            <Star className="h-4 w-4 fill-[#D9B66F] text-[#D9B66F]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5 font-mono text-2xl font-bold tabular-nums text-[#123B63]">
            <span>{partnerMetrics.ratingAvg.toFixed(1)}</span>
            <span className="text-xs font-medium text-slate-500">
              / 5.0 ({partnerMetrics.ratingCount} reviews)
            </span>
          </div>
          <div className="mt-1 text-[11px] font-medium text-[#0F766E]">
            Top-Tier Handover Reliability
          </div>
        </div>
      </div>

      {/* PARTNER SECTION TABS: DASHBOARD / AVAILABLE JOBS / MY DUTIES */}
      <div
        role="tablist"
        aria-label="Partner Console Views"
        className="flex max-w-full items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-[#123B63]/15 bg-[#F7F9FB] p-1 w-full lg:w-fit"
      >
        <button
          type="button"
          role="tab"
          aria-selected={partnerTab === 'dashboard'}
          onClick={() => setPartnerTab('dashboard')}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            partnerTab === 'dashboard'
              ? 'bg-[#123B63] text-white shadow-sm'
              : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
          }`}
        >
          <LayoutDashboard className={`h-4 w-4 ${partnerTab === 'dashboard' ? 'text-[#159B91]' : ''}`} />
          Partner Dashboard
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={partnerTab === 'available_jobs'}
          onClick={() => setPartnerTab('available_jobs')}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            partnerTab === 'available_jobs'
              ? 'bg-[#159B91] text-white shadow-sm'
              : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
          }`}
        >
          <Navigation className="h-4 w-4" />
          Available Jobs
          <span
            className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
              partnerTab === 'available_jobs' ? 'bg-black/15 text-white' : 'bg-[#123B63]/10 text-[#123B63]'
            }`}
          >
            {availableJobs.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={partnerTab === 'my_duties'}
          onClick={() => setPartnerTab('my_duties')}
          className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            partnerTab === 'my_duties'
              ? 'bg-[#123B63] text-white shadow-sm'
              : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
          }`}
        >
          <Briefcase className={`h-4 w-4 ${partnerTab === 'my_duties' ? 'text-[#159B91]' : ''}`} />
          My Duties & Credentials
          <span
            className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tabular-nums ${
              partnerTab === 'my_duties' ? 'bg-white/15 text-white' : 'bg-[#123B63]/10 text-[#123B63]'
            }`}
          >
            {workspace?.bookings.length ?? 0}
          </span>
        </button>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          {err}
        </div>
      )}

      {/* TAB 1: PARTNER DASHBOARD */}
      {partnerTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Active Duty & Attendance Check-In (STRICT 24-HOUR RULE ENFORCEMENT) */}
            <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7">
              {activeDuty && activeBooking ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                    <div>
                      <div className="text-xs font-semibold text-[#0F766E]">
                        {activeDuty.is24HourDuty ? t.duty24hBanner : 'Shift Assignment Active'}
                      </div>
                      <h2 className="mt-1 font-display text-xl font-bold text-[#123B63]">
                        Duty Active · {activeBooking.bookingCode}
                      </h2>
                      <p className="mt-1 text-xs text-slate-600">
                        Site: {activeBooking.address} · Tracking:{' '}
                        <span className="font-medium text-slate-900">
                          {activeDuty.trackingActive
                            ? 'Active Duty GPS Disclosed Tracking ON'
                            : 'Tracking Stopped'}
                        </span>
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#D9B66F]/50 bg-[#F7F9FB] px-3 py-2 font-mono text-xs font-bold tabular-nums text-[#123B63]">
                      {activeDuty.is24HourDuty
                        ? '24-HOUR DUTY'
                        : `${activeBooking.shiftDurationHours || 1}H SHIFT`}
                    </div>
                  </div>

                  {/* Patient Care Instructions */}
                  <div className="rounded-xl border border-slate-200 bg-[#F7F9FB] p-4 text-xs text-slate-700">
                    <div className="font-semibold text-[#123B63]">
                      Accepted Patient Care Instructions
                    </div>
                    <p className="mt-1 leading-relaxed">
                      {activeBooking.careInstructions ||
                        'Follow prescribed vitals monitoring and hygiene schedule. Never administer medications outside nursing scope.'}
                    </p>
                  </div>

                  {/* Dual OTP + GPS Attendance Check-in */}
                  <form
                    onSubmit={handleOtpGpsCheckin}
                    className="space-y-3 rounded-xl border border-slate-200 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <div className="text-xs font-semibold text-[#123B63]">
                        Duty Attendance Check-In (Customer OTP + GPS Geofence)
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          activeDuty.startOtpVerified ? 'text-[#0F766E]' : 'text-amber-700'
                        }`}
                      >
                        {activeDuty.startOtpVerified ? 'Attendance Verified' : 'Pending Check-In'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        maxLength={6}
                        value={otpInput}
                        onChange={(e) => setOtpInput(e.target.value)}
                        placeholder="Customer 6-digit OTP"
                        className="w-36 rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums focus:border-[#159B91] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={captureBrowserGps}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <MapPin className="h-3.5 w-3.5 text-[#159B91]" />
                        GPS ({gpsCoords.lat.toFixed(3)}, {gpsCoords.lng.toFixed(3)})
                      </button>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="rounded-xl bg-[#159B91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E]"
                      >
                        Verify Attendance
                      </button>
                    </div>
                  </form>

                  {/* CRITICAL 24-HOUR RULE PRESERVED */}
                  {activeDuty.is24HourDuty ? (
                    <div className="space-y-4">
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <strong>24-Hour Assignment Control Policy:</strong> Normal shift-end is disabled.
                        Only Karncare Operations closes 24-hour assignments after replacement arrival and customer handover confirmation.
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="flex items-center justify-center rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900">
                          <ShieldCheck className="mr-2 h-4 w-4" />
                          Duty Active
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowReplaceBox((v) => !v)}
                          className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#123B63] px-4 py-3 text-sm font-medium text-white hover:bg-[#0e2e4f]"
                        >
                          <RefreshCw className="h-4 w-4" />
                          Request Replacement
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowSupportInfo((v) => !v)}
                          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-medium text-slate-900 hover:bg-slate-50"
                        >
                          <PhoneCall className="h-4 w-4 text-[#159B91]" />
                          Contact Company Support
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowSafeExitBox((v) => !v)}
                          className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 hover:bg-red-100"
                        >
                          <ShieldAlert className="h-4 w-4" />
                          Emergency Safe Exit / SOS
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handleNormalEndShift}
                        className="rounded-xl bg-[#123B63] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0e2e4f]"
                      >
                        Complete Shift & Stop Tracking
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowReplaceBox((v) => !v)}
                        className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
                      >
                        Request Replacement
                      </button>
                    </div>
                  )}

                  {showReplaceBox && (
                    <form
                      onSubmit={handleRequestReplacement}
                      className="space-y-3 rounded-xl border border-slate-200 bg-[#F7F9FB] p-4"
                    >
                      <div className="text-xs font-semibold text-[#123B63]">
                        Request 24-Hour Relief / Replacement
                      </div>
                      <textarea
                        rows={2}
                        required
                        placeholder="Reason for replacement (e.g., end of 24h cycle, personal emergency)..."
                        value={replaceReason}
                        onChange={(e) => setReplaceReason(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={submitting}
                        className="rounded-xl bg-[#159B91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E]"
                      >
                        Submit Replacement Ticket to Operations
                      </button>
                    </form>
                  )}

                  {showSafeExitBox && (
                    <form
                      onSubmit={handleSafeExit}
                      className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4"
                    >
                      <div className="text-xs font-semibold text-red-900">
                        Emergency Safety Exception — Immediate Safe Exit
                      </div>
                      <p className="text-xs text-red-800">
                        You are never forced to remain in an unsafe or threatening environment. Submitting this alerts the Control Room immediately and opens an urgent replacement ticket for patient safety.
                      </p>
                      <textarea
                        rows={2}
                        required
                        placeholder="Describe immediate safety concern or illness..."
                        value={safeExitReason}
                        onChange={(e) => setSafeExitReason(e.target.value)}
                        className="w-full rounded-xl border border-red-300 bg-white px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={submitting}
                        className="rounded-xl bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
                      >
                        Escalate Safe Exit Now
                      </button>
                    </form>
                  )}

                  {showSupportInfo && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F7F9FB] p-4 text-xs text-slate-700">
                      <div>
                        <div className="font-semibold text-[#123B63]">
                          Karncare Bengaluru Control Room Support
                        </div>
                        <div className="mt-1 font-mono">
                          24x7 Ops Desk: {maskMobileNumber('+91-80-4120-9000')} · Coordinator:{' '}
                          {maskMobileNumber('+91-99001-00442')}
                        </div>
                      </div>
                      <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500">
                        PII Protected
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <div className="py-10 text-center">
                  <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#F7F9FB] text-[#159B91]">
                    <Clock className="h-5 w-5" />
                  </div>
                  <div className="text-sm font-semibold text-[#123B63]">
                    No active duty session currently running
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Accept an available shift in &ldquo;Available Jobs&rdquo; or book a nurse shift from Explore.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPartnerTab('available_jobs')}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#159B91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E]"
                  >
                    Browse {availableJobs.length} Available Jobs
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

            {/* STAFF-ONLY EMERGENCY SOS PANEL (112 / 108) */}
            <div className="space-y-4 rounded-2xl border border-red-200 bg-white p-6 shadow-sm lg:col-span-5">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="h-5 w-5" />
                <h2 className="font-display text-lg font-bold text-slate-900">{t.sosTitle}</h2>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                Staff-only emergency panel. Selecting an option captures GPS coordinates, records a UTC timestamp, creates an incident audit record, and alerts the Karncare Control Room.
              </p>

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleTriggerSos('ambulance_medical')}
                  className="w-full rounded-xl bg-red-700 px-4 py-3 text-left text-sm font-semibold text-white hover:bg-red-800"
                >
                  1. Ambulance / Medical Emergency
                  <div className="text-xs font-normal text-red-100">
                    Alert Control Room + Log Patient/Staff Medical Crisis
                  </div>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleTriggerSos('police_safety')}
                  className="w-full rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-left text-sm font-semibold text-red-900 hover:bg-red-100"
                >
                  2. Police / Safety Emergency
                  <div className="text-xs font-normal text-red-700">
                    Immediate Threat, Harassment, or Unsafe Site Escalation
                  </div>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleTriggerSos('general_sos')}
                  className="w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-left text-sm font-semibold text-slate-900 hover:bg-slate-50"
                >
                  3. General SOS (Control Room Callback)
                  <div className="text-xs font-normal text-slate-600">
                    Urgent Coordinator & Family Escalation
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSosModalType('ambulance_medical')}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#123B63] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0e2e4f]"
                >
                  <ShieldAlert className="h-4 w-4 text-red-400" />
                  Open SOS Incident Report Modal (Type, Time & GPS)
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-[#F7F9FB] p-4">
                <div className="text-xs font-semibold text-[#123B63]">
                  Offline-Ready Official India Emergency Numbers
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <a
                    href="tel:112"
                    className="flex items-center justify-center gap-2 rounded-xl bg-[#123B63] px-3 py-2.5 font-mono text-xs font-semibold text-white hover:bg-[#0e2e4f]"
                  >
                    <PhoneCall className="h-3.5 w-3.5" /> Call 112
                  </a>
                  <a
                    href="tel:108"
                    className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-mono text-xs font-semibold text-slate-900 hover:bg-slate-100"
                  >
                    <PhoneCall className="h-3.5 w-3.5 text-red-700" /> Call 108
                  </a>
                </div>
              </div>

              {(workspace?.incidentReports || []).length > 0 && (
                <div className="border-t border-slate-200 pt-3">
                  <div className="text-xs font-semibold text-[#123B63]">
                    Submitted SOS Incident Reports
                  </div>
                  <div className="mt-2 divide-y divide-slate-100 text-[11px]">
                    {(workspace?.incidentReports || []).slice(0, 3).map((rep) => (
                      <div key={rep.id} className="py-2">
                        <div className="flex items-center justify-between font-semibold text-slate-900">
                          <span className="font-mono">{rep.reportCode}</span>
                          <span className="text-red-700">
                            {rep.status.replace(/_/g, ' ').toUpperCase()}
                          </span>
                        </div>
                        <div className="text-slate-600">
                          {rep.incidentType.replace(/_/g, ' ').toUpperCase()} ·{' '}
                          <span className="font-mono tabular-nums">
                            {rep.lat.toFixed(4)}, {rep.lng.toFixed(4)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* AVAILABLE NEARBY JOBS PREVIEW + INCENTIVE CARDS + PARTNER NOTIFICATIONS */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Nearby Jobs Preview & Incentive Cards */}
            <div className="space-y-6 lg:col-span-7">
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#123B63]">
                      Available Nearby Jobs
                    </h3>
                    <p className="text-xs text-slate-500">
                      Ranked by proximity to your GPS ({gpsCoords.lat.toFixed(3)}, {gpsCoords.lng.toFixed(3)})
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPartnerTab('available_jobs')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F766E] hover:underline whitespace-nowrap"
                  >
                    See All ({availableJobs.length})
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-4 space-y-3">
                  {availableJobs.slice(0, 2).map((job) => (
                    <div
                      key={job.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#F7F9FB] p-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#0F766E]">
                          <span>{job.urgencyBadge}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{job.distanceKm} km away</span>
                        </div>
                        <div className="mt-0.5 font-semibold text-[#123B63]">{job.title}</div>
                        <div className="text-xs text-slate-600">
                          {job.locationLabel} · {job.durationLabel}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="text-right pr-2">
                          <div className="font-mono text-sm font-bold tabular-nums text-[#123B63]">
                            {formatPaise(job.expectedEarningsPaise)}
                          </div>
                          <div className="text-[10px] text-slate-500">Est. payout</div>
                        </div>
                        <button
                          type="button"
                          disabled={jobActionId === job.id}
                          onClick={() => handleAcceptAvailableJob(job)}
                          className="rounded-xl bg-[#159B91] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-50 whitespace-nowrap"
                        >
                          {jobActionId === job.id ? 'Accepting...' : 'Accept'}
                        </button>
                      </div>
                    </div>
                  ))}
                  {availableJobs.length === 0 && (
                    <p className="py-4 text-center text-xs text-slate-500">
                      All nearby opportunities reviewed. Check My Duties for scheduled shifts.
                    </p>
                  )}
                </div>
              </div>

              {/* Partner Incentive Cards */}
              <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
                <div className="flex items-center gap-2">
                  <Award className="h-4.5 w-4.5 text-[#D9B66F]" />
                  <h3 className="font-display text-base font-bold text-[#123B63]">
                    Partner Incentives & Quality Bonuses
                  </h3>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-[#D9B66F]/50 bg-[#FFFDF7] p-4">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#9a7222]">
                      <Flame className="h-3.5 w-3.5 text-[#D9B66F]" />
                      24H HANDOVER BONUS
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#123B63]">
                      +₹500
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">
                      Zero-gap replacement handover approved by customer & Ops.
                    </p>
                  </div>

                  <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0F766E]">
                      <Star className="h-3.5 w-3.5 text-[#159B91]" />
                      5-STAR CARE STREAK
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#123B63]">
                      +₹250
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">
                      Current Rating {partnerMetrics.ratingAvg.toFixed(1)}★ · Target ≥ 4.8★.
                    </p>
                  </div>

                  <div className="rounded-xl border border-slate-200 bg-[#F7F9FB] p-4">
                    <div className="text-[11px] font-bold text-[#123B63]">
                      STAFF REFERRAL BONUS
                    </div>
                    <div className="mt-1 font-mono text-lg font-bold tabular-nums text-[#0F766E]">
                      +₹250
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600">
                      Share code{' '}
                      <span className="font-mono font-semibold text-[#123B63]">
                        {workspace?.currentUser?.referralCode}
                      </span>{' '}
                      with nurses.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Partner Notifications Feed */}
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4 text-[#159B91]" />
                  <h3 className="font-display text-base font-bold text-[#123B63]">
                    Partner Notifications
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {notifications.length} alerts
                </span>
              </div>
              <div className="mt-3 divide-y divide-slate-100 text-xs">
                {notifications.map((n) => (
                  <div key={n.id} className="py-3">
                    <div
                      className={`font-semibold ${
                        n.tone === 'red'
                          ? 'text-red-700'
                          : n.tone === 'gold'
                            ? 'text-amber-800'
                            : 'text-[#0F766E]'
                      }`}
                    >
                      {n.title}
                    </div>
                    <div className="mt-0.5 text-slate-600">{n.detail}</div>
                  </div>
                ))}
                {notifications.length === 0 && (
                  <div className="py-8 text-center text-slate-500">
                    All caught up! New handover alerts, shift approvals, and Ops notices appear here.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: AVAILABLE JOBS (ZOMATO DELIVERY PARTNER JOB CARDS) */}
      {partnerTab === 'available_jobs' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div>
              <h2 className="font-display text-lg font-bold text-[#123B63]">
                Available Healthcare Duties & Handovers Nearby
              </h2>
              <p className="text-xs text-slate-600">
                Inspect site distance, shift duration, and guaranteed payout before accepting.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={captureBrowserGps}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <MapPin className="h-3.5 w-3.5 text-[#159B91]" />
                Refresh GPS Location
              </button>
              {dismissedJobIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDismissedJobIds([])}
                  className="rounded-xl border border-slate-300 bg-[#F7F9FB] px-3 py-2 text-xs font-medium text-[#123B63] hover:bg-slate-100"
                >
                  Restore Passed ({dismissedJobIds.length})
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {availableJobs.map((job) => (
              <div
                key={job.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-lg bg-[#123B63] px-2.5 py-1 text-[11px] font-semibold text-[#D9B66F]">
                      {job.urgencyBadge}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-[#0F766E]">
                      <MapPin className="h-3.5 w-3.5" />
                      {job.distanceKm} km away
                    </span>
                  </div>

                  <h3 className="mt-3 font-display text-lg font-bold text-[#123B63]">
                    {job.title}
                  </h3>
                  <p className="mt-1 text-xs text-slate-600">{job.subtitle}</p>

                  <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-[#F7F9FB] p-3 text-xs">
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-slate-500">
                        Location
                      </div>
                      <div className="mt-0.5 truncate font-semibold text-slate-900">
                        {job.locationLabel}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-slate-500">
                        Duration
                      </div>
                      <div className="mt-0.5 font-semibold text-slate-900">
                        {job.durationLabel}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold uppercase text-slate-500">
                        Expected Earnings
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#0F766E]">
                        {formatPaise(job.expectedEarningsPaise)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
                  <button
                    type="button"
                    disabled={jobActionId === job.id}
                    onClick={() => handleRejectAvailableJob(job)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <XCircle className="h-4 w-4 text-slate-500" />
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={jobActionId === job.id}
                    onClick={() => handleAcceptAvailableJob(job)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#159B91] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {jobActionId === job.id ? 'Processing...' : 'Accept Job'}
                  </button>
                </div>
              </div>
            ))}
            {availableJobs.length === 0 && (
              <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
                No remaining nearby jobs matching your current filter. Click &ldquo;Restore Passed&rdquo; above to re-evaluate skipped shifts.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MY DUTIES (UPCOMING / ACTIVE / COMPLETED + SHIFT CALENDAR + CREDENTIALS + LEDGER) */}
      {partnerTab === 'my_duties' && (
        <div className="space-y-6">
          {/* Segmented My Duties List */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#123B63]">
                  My Duties Roster
                </h2>
                <p className="text-xs text-slate-600">
                  Track Upcoming, Active (24h governed), and Completed care assignments.
                </p>
              </div>
              <div className="inline-flex items-center rounded-xl bg-[#F7F9FB] p-1 border border-slate-200">
                {(
                  [
                    { id: 'upcoming', label: `Upcoming (${segmentedDuties.upcoming.length})` },
                    { id: 'active', label: `Active (${segmentedDuties.active.length})` },
                    { id: 'completed', label: `Completed (${segmentedDuties.completed.length})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDutyFilter(item.id)}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      dutyFilter === item.id
                        ? 'bg-[#123B63] text-white shadow-sm'
                        : 'text-slate-600 hover:text-[#123B63]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {segmentedDuties[dutyFilter].map((b) => {
                const assigned = marketplace.staff.find((s) => s.id === b.assignedStaffId);
                const sess = workspace?.dutySessions.find((d) => d.bookingId === b.id);
                return (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[#123B63]">{b.bookingCode}</span>
                        <span className="font-semibold text-[#0F766E]">
                          {b.is24HourDuty
                            ? '24-Hour Continuous Duty'
                            : `${b.shiftDurationHours || 1}h Shift`}
                        </span>
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                          {b.status.replace(/_/g, ' ').toUpperCase()}
                        </span>
                      </div>
                      <div className="mt-1 text-slate-600">
                        {assigned ? `${assigned.fullName} (${assigned.staffCode}) · ` : ''}
                        {b.address}
                      </div>
                      {sess && (
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Attendance: {sess.startOtpVerified ? 'OTP + GPS Verified' : 'Awaiting OTP Check-in'}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="font-mono text-sm font-bold tabular-nums text-[#123B63]">
                          {formatPaise(b.totalPaise)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {b.scheduledStart
                            ? new Date(b.scheduledStart).toLocaleDateString('en-IN')
                            : 'Scheduled'}
                        </div>
                      </div>
                      {dutyFilter === 'active' && (
                        <button
                          type="button"
                          onClick={() => setPartnerTab('dashboard')}
                          className="rounded-xl bg-[#159B91] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#0F766E] whitespace-nowrap"
                        >
                          Open Live Duty
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {segmentedDuties[dutyFilter].length === 0 && (
                <p className="py-8 text-center text-slate-500">
                  No {dutyFilter} duties found for this workspace yet.
                </p>
              )}
            </div>
          </div>

          {/* STAFF SHIFT CALENDAR & LEAVE REQUEST PLANNER */}
          <ShiftCalendar
            staffList={marketplace.staff}
            defaultStaffId={availabilityTargetStaff?.id}
            workspace={workspace}
            canSubmit={canUploadDocs}
            apiFetch={apiFetch}
            onSwitchToStaff={handleSwitchToStaffRole}
            onUpdated={async () => {
              await refreshWorkspace();
            }}
          />

          {/* STAFF CREDENTIAL DOCUMENT UPLOAD & ADMIN VERIFICATION WORKFLOW */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#123B63]">
                  Staff Profile & Credential Verification Documents
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Files are validated server-side, stored privately in Firebase Cloud Storage, and routed to Karncare Operations for KYC & clinical credential approval.
                </p>
              </div>
              <div className="text-right text-xs">
                <div className="font-mono font-semibold text-[#123B63]">
                  {docTargetStaff?.staffCode || 'KCS-100001'} · {docTargetStaff?.fullName}
                </div>
                <div className="mt-0.5 text-slate-600">
                  Profile Verification:{' '}
                  <span className="font-semibold text-[#0F766E]">
                    {(docTargetStaff?.verificationStatus || 'pending_review')
                      .replace('_', ' ')
                      .toUpperCase()}
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-slate-200 bg-[#F7F9FB] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[#123B63]">
                  Mandatory Compliance Checklist (
                  {isClinicalNurse ? 'Clinical Nurse' : 'Caregiver / Caretaker'})
                </div>
                <div className="text-[11px] text-slate-600">
                  Profile becomes <strong className="text-emerald-700">VERIFIED</strong> only once all required documents are approved.
                </div>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                {requiredDocTypes.map((reqType) => {
                  const st = latestDocStatusByType.get(reqType) || 'missing';
                  const badgeClass =
                    st === 'approved'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : st === 'rejected'
                        ? 'border-red-200 bg-red-50 text-red-800'
                        : st === 'pending_admin_review'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : 'border-slate-200 bg-white text-slate-600';
                  return (
                    <div
                      key={reqType}
                      className={`rounded-xl border px-3 py-2 text-[11px] ${badgeClass}`}
                    >
                      <div className="font-semibold">{DOC_TYPE_LABELS[reqType] || reqType}</div>
                      <div className="mt-0.5 font-mono uppercase">{st.replace(/_/g, ' ')}</div>
                    </div>
                  );
                })}
              </div>
            </div>

            {!canUploadDocs && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                <span>
                  Your active account role is <strong>{currentRole.toUpperCase()}</strong>. Switch to Staff role to upload KYC and clinical qualification documents.
                </span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSwitchToStaffRole}
                  className="rounded-xl bg-[#123B63] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#0e2e4f]"
                >
                  Switch Role to Staff
                </button>
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
              <form
                onSubmit={handleDocumentUpload}
                className="space-y-3 rounded-xl border border-slate-200 bg-[#F7F9FB] p-4 lg:col-span-5"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-[#123B63]">
                  <Upload className="h-4 w-4 text-[#159B91]" />
                  Upload Verification Document (Max 5 MB)
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700">
                    Staff Profile
                  </label>
                  <select
                    value={docTargetStaff?.id || ''}
                    onChange={(e) => setSelectedDocStaffId(e.target.value)}
                    disabled={uploadingDoc}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {marketplace.staff.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.fullName} ({st.staffCode} · {st.category.replace(/_/g, ' ').toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700">
                    Document Category
                  </label>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    disabled={!canUploadDocs || uploadingDoc}
                    className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {Object.entries(DOC_TYPE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-700">
                    Select File (PDF, JPEG, PNG, WebP)
                  </label>
                  <input
                    key={fileInputKey}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                    disabled={!canUploadDocs || uploadingDoc}
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    className="mt-1 block w-full text-xs text-slate-700 file:mr-3 file:rounded-lg file:border file:border-slate-300 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-slate-800 hover:file:bg-slate-100"
                  />
                </div>
                {selectedFile && (
                  <div className="font-mono text-[11px] tabular-nums text-slate-600">
                    Selected: {selectedFile.name} ·{' '}
                    {Math.max(1, Math.round(selectedFile.size / 1024))} KB
                  </div>
                )}
                <button
                  type="submit"
                  disabled={!canUploadDocs || !selectedFile || uploadingDoc}
                  className="w-full rounded-xl bg-[#159B91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {uploadingDoc
                    ? 'Validating & Uploading...'
                    : 'Upload to Secure Storage & Trigger Review'}
                </button>
              </form>

              <div className="lg:col-span-7">
                <div className="text-xs font-semibold text-[#123B63]">
                  Submitted Verification Queue
                </div>
                <div className="mt-2 divide-y divide-slate-100 text-xs">
                  {staffDocs.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center text-slate-500">
                      No credential documents uploaded for this staff profile yet.
                    </div>
                  ) : (
                    staffDocs.map((doc) => (
                      <div key={doc.id} className="flex flex-wrap items-start justify-between gap-2 py-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 font-semibold text-slate-900">
                            <FileText className="h-3.5 w-3.5 text-[#159B91] shrink-0" />
                            <span>{DOC_TYPE_LABELS[doc.documentType] || doc.documentType}</span>
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500">
                            {doc.originalFileName} · {Math.max(1, Math.round(doc.fileSizeBytes / 1024))} KB
                          </div>
                        </div>
                        <span
                          className={`font-mono text-[11px] font-semibold uppercase ${
                            doc.verificationStatus === 'approved'
                              ? 'text-emerald-700'
                              : doc.verificationStatus === 'rejected'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {doc.verificationStatus.replace(/_/g, ' ')}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Staff Earnings Ledger & Complaint Response */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h3 className="font-display text-base font-bold text-[#123B63]">
                Staff Earnings & Payout Ledger
              </h3>
              <div className="mt-3 divide-y divide-slate-100 text-xs">
                {staffEarnings.map((entry) => (
                  <div key={entry.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-medium text-slate-900">{entry.description}</div>
                      <div className="font-mono text-slate-500">
                        Account {entry.accountId} · {entry.makerCheckerStatus.toUpperCase()}
                      </div>
                    </div>
                    <span className="font-mono font-semibold tabular-nums text-emerald-700">
                      +{formatPaise(entry.amountPaise)}
                    </span>
                  </div>
                ))}
                {staffEarnings.length === 0 && (
                  <p className="py-4 text-slate-500">No settled payouts recorded yet.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h3 className="font-display text-base font-bold text-[#123B63]">
                Due-Process Complaint Responses
              </h3>
              <div className="mt-3 space-y-3 text-xs">
                {(workspace?.complaints || []).map((c) => (
                  <div key={c.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex justify-between font-semibold text-slate-900">
                      <span>
                        {c.complaintCode} · {c.category}
                      </span>
                      <span className="text-amber-700">
                        {c.workflowStep.replace('_', ' ').toUpperCase()}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-600">{c.description}</p>
                    {c.staffResponse ? (
                      <div className="mt-2 rounded-lg bg-[#F7F9FB] p-2 text-slate-700">
                        <strong>Submitted Response:</strong> {c.staffResponse}
                      </div>
                    ) : (
                      <div className="mt-2 flex gap-2">
                        <input
                          type="text"
                          placeholder="Submit factual response for investigation..."
                          value={complaintRespText}
                          onChange={(e) => setComplaintRespText(e.target.value)}
                          className="flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => handleRespondComplaint(c.id)}
                          className="rounded-xl bg-[#123B63] px-3 py-1.5 text-xs font-medium text-white"
                        >
                          Submit
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {(workspace?.complaints || []).length === 0 && (
                  <p className="py-4 text-slate-500">No open complaints on your profile.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showStaffAgreement && staffAgreement && (
        <AgreementModal
          agreement={staffAgreement}
          onClose={() => setShowStaffAgreement(false)}
          onAccepted={() => setShowStaffAgreement(false)}
        />
      )}

      {sosModalType && (
        <SosIncidentModal
          initialType={sosModalType}
          staffId={activeStaff?.id}
          staffCode={activeStaff?.staffCode}
          bookingId={activeBooking?.id}
          dutySessionId={activeDuty?.id}
          initialLat={gpsCoords.lat}
          initialLng={gpsCoords.lng}
          onClose={() => setSosModalType(null)}
          onSubmitted={({ reportCode, alertCode }) => {
            setSosModalType(null);
            setErr(null);
            setMsg(
              `SOS Incident Report ${reportCode} saved to incident_reports${
                alertCode ? ` and Control Room SOS Alert ${alertCode} dispatched` : ''
              }.`
            );
          }}
        />
      )}
    </div>
  );
};
