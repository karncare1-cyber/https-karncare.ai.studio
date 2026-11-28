import React, { useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  Eye,
  FileText,
  MessageSquareWarning,
  Phone,
  Pill,
  Plus,
  RefreshCw,
  Share2,
  ShieldCheck,
  Star,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { formatPaise } from '../types/karncare.ts';
import {
  computeInvoiceTaxSummary,
  downloadBillingHistoryPdf,
  downloadKarncareInvoicePdf,
  type InvoicePdfInput,
} from '../utils/invoice-pdf.ts';
import { maskMobileNumber } from '../utils/phone-mask.ts';
import { VISIT_ALERT_WINDOW_MS, formatVisitCountdown } from '../utils/visit-reminders.ts';
import { AgreementModal } from './AgreementModal.tsx';
import { CareCoordinatorChatWidget } from './CareCoordinatorChatWidget.tsx';
import { CareGuidesPanel } from './CareGuidesPanel.tsx';
import { InsuranceClaimsPanel } from './InsuranceClaimsPanel.tsx';
import { MedicalRecordsPanel } from './MedicalRecordsPanel.tsx';
import { MedicationRemindersPanel } from './MedicationRemindersPanel.tsx';
import { ReviewRatingModal } from './ReviewRatingModal.tsx';
import { VerifiedCaregiverBadge } from './VerifiedCaregiverBadge.tsx';

export const CustomerFamilyView: React.FC = () => {
  const { workspace, marketplace, language, apiFetch, refreshWorkspace, firebaseUser, signInWithGoogle } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [showAgreement, setShowAgreement] = useState(false);

  // Patient + Family form
  const [patientName, setPatientName] = useState('');
  const [age, setAge] = useState('72');
  const [gender, setGender] = useState('Female');
  const [locality, setLocality] = useState('Indiranagar');
  const [address, setAddress] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('+91-98450-11223');
  const [familyName, setFamilyName] = useState('');
  const [familyMobile, setFamilyMobile] = useState('');

  // Referral form
  const [refereeName, setRefereeName] = useState('');
  const [applyReferralCode, setApplyReferralCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Complaint form
  const [complaintCat, setComplaintCat] = useState('Punctuality & Shift Arrival Delay');
  const [complaintDesc, setComplaintDesc] = useState('');
  const [complaintSeverity, setComplaintSeverity] = useState('standard');

  // Portal tab navigation
  const [activeTab, setActiveTab] = useState<
    'care' | 'insurance' | 'medical_records' | 'medication_reminders' | 'care_guides'
  >('care');

  // Review & Rating state
  const [reviewModalBookingId, setReviewModalBookingId] = useState<string | null>(null);

  // Invoice filter & tax preview modal
  const [invoiceFilter, setInvoiceFilter] = useState<'completed' | 'all'>('completed');
  const [previewInvoiceId, setPreviewInvoiceId] = useState<string | null>(null);

  if (!firebaseUser) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#123B63] text-[#D9B66F]">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h2 className="font-display text-xl font-bold text-[#123B63]">
            Sign in to access Customer & Family Care Portal
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-slate-600">
            Manage patient profiles, view active nurse attendance OTPs, approve 24-hour replacements, chat with your Care Coordinator, and download itemised GST invoices.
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

  const customerAgreement = marketplace.agreements.find((a) => a.role === 'customer');
  const hasSignedAgreement = workspace?.agreementAcceptances.some((a) => a.role === 'customer');

  const serviceCreditPaise =
    workspace?.ledgerEntries
      .filter((l) => l.ledgerType === 'customer_service_credit')
      .reduce((acc, l) => acc + (l.direction === 'credit' ? l.amountPaise : -l.amountPaise), 0) ?? 0;

  const enrichedInvoices = (workspace?.invoices || []).map((inv) => {
    const booking = workspace?.bookings.find((b) => b.id === inv.bookingId);
    const staff = booking?.assignedStaffId
      ? marketplace.staff.find((s) => s.id === booking.assignedStaffId)
      : undefined;
    const provider = booking?.providerId
      ? marketplace.providers.find((p) => p.id === booking.providerId)
      : undefined;
    const service = booking?.serviceId
      ? marketplace.services.find((s) => s.id === booking.serviceId)
      : undefined;
    const patient = booking?.patientId
      ? workspace?.patients.find((p) => p.id === booking.patientId)
      : undefined;

    const isCompleted = booking?.status === 'completed';
    const serviceDescription =
      service?.title ||
      (booking?.bookingType === 'equipment_rental'
        ? 'Medical Equipment Rental & Setup'
        : booking?.bookingType === 'pharmacy_order'
        ? 'Verified Pharmacy Order'
        : booking?.is24HourDuty
        ? '24-Hour Continuous Home Care Duty'
        : booking?.shiftDurationHours
        ? `${booking.shiftDurationHours}-Hour Shift Nursing / Care`
        : 'Home Healthcare Service');
    const providerOrStaffLabel = staff
      ? `${staff.fullName} (${staff.staffCode} · ${staff.qualification})`
      : provider
      ? `${provider.name} (${provider.providerCode})`
      : inv.issuerName;

    return {
      inv,
      booking,
      patient,
      isCompleted,
      serviceDescription,
      providerOrStaffLabel,
      taxSummary: computeInvoiceTaxSummary(inv),
    };
  });

  const completedInvoiceCount = enrichedInvoices.filter((item) => item.isCompleted).length;
  const displayedInvoices =
    invoiceFilter === 'completed'
      ? enrichedInvoices.filter((item) => item.isCompleted)
      : enrichedInvoices;

  const selectedInvoiceItem = previewInvoiceId
    ? enrichedInvoices.find((item) => item.inv.id === previewInvoiceId)
    : undefined;

  const handleDownloadInvoicePdf = (item: (typeof enrichedInvoices)[number]) => {
    if (!workspace?.currentUser) return;
    try {
      const pdfInput: InvoicePdfInput = {
        invoice: item.inv,
        booking: item.booking,
        customer: {
          karncareId: workspace.currentUser.karncareId,
          fullName: workspace.currentUser.fullName,
          email: workspace.currentUser.email,
          mobile: workspace.currentUser.mobile,
        },
        patientName: item.patient?.patientName,
        serviceDescription: item.serviceDescription,
        providerOrStaffLabel: item.providerOrStaffLabel,
      };
      const fileName = downloadKarncareInvoicePdf(pdfInput);
      setErrMsg(null);
      setStatusMsg(`Downloaded GST Tax Invoice PDF (${fileName}).`);
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to generate PDF invoice');
    }
  };

  const handleExportBillingHistoryPdf = () => {
    if (!workspace?.currentUser) return;
    const completedItems = enrichedInvoices.filter((item) => item.isCompleted);
    if (completedItems.length === 0) {
      setErrMsg('No completed care invoices or payment receipts are available to export yet.');
      return;
    }
    try {
      const customerInfo = {
        karncareId: workspace.currentUser.karncareId,
        fullName: workspace.currentUser.fullName,
        email: workspace.currentUser.email,
        mobile: workspace.currentUser.mobile,
      };
      const pdfInputs: InvoicePdfInput[] = completedItems.map((item) => ({
        invoice: item.inv,
        booking: item.booking,
        customer: customerInfo,
        patientName: item.patient?.patientName,
        serviceDescription: item.serviceDescription,
        providerOrStaffLabel: item.providerOrStaffLabel,
      }));
      const fileName = downloadBillingHistoryPdf({
        items: pdfInputs,
        customer: customerInfo,
        serviceCreditPaise,
      });
      setErrMsg(null);
      setStatusMsg(
        `Exported consolidated Billing History PDF (${fileName}) containing ${completedItems.length} completed ${
          completedItems.length === 1 ? 'invoice & receipt' : 'invoices & receipts'
        }.`
      );
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to export billing history PDF');
    }
  };

  const handleReplacementAction = async (ticketId: string, action: string) => {
    setSubmitting(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/v1/replacements/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action }),
      });
      await refreshWorkspace();
      setStatusMsg(
        action === 'customer_approve'
          ? 'Proposed replacement staff approved. Awaiting replacement arrival & handover.'
          : 'Customer handover confirmed. Operations will now officially close the previous 24h duty.'
      );
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestReplacement = async (dutySessionId: string) => {
    setSubmitting(true);
    setErrMsg(null);
    try {
      await apiFetch('/api/v1/replacements', {
        method: 'POST',
        body: JSON.stringify({
          dutySessionId,
          reason: 'Customer requested replacement staff rotation',
          requestedByRole: 'customer',
        }),
      });
      await refreshWorkspace();
      setStatusMsg('Replacement request ticket created and alerted to Karncare Operations.');
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : 'Failed to request replacement');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreatePatient = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrMsg(null);
    try {
      await apiFetch('/api/v1/patients', {
        method: 'POST',
        body: JSON.stringify({
          patientName,
          age: Number(age),
          gender,
          locality,
          address,
          emergencyContactName: workspace?.currentUser.fullName || 'Primary Contact',
          emergencyContactPhone: emergencyPhone,
          familyMemberName: familyName,
          familyMemberMobile: familyMobile,
          relationship: 'Authorised Family Member',
        }),
      });
      setPatientName('');
      setAddress('');
      setFamilyName('');
      setFamilyMobile('');
      await refreshWorkspace();
      setStatusMsg('Patient profile and authorised family access saved.');
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to save patient profile');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateReferral = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrMsg(null);
    try {
      await apiFetch('/api/v1/referrals', {
        method: 'POST',
        body: JSON.stringify({
          refereeName,
          refereeRole: 'customer',
          referralType: 'customer_to_customer',
        }),
      });
      setRefereeName('');
      await refreshWorkspace();
      setStatusMsg('Referral registered. Reward credits after verified qualifying booking.');
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : 'Referral failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApplyReferralCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyReferralCode.trim()) return;
    setSubmitting(true);
    setErrMsg(null);
    try {
      const res = await apiFetch('/api/v1/referrals/register', {
        method: 'POST',
        body: JSON.stringify({ referralCode: applyReferralCode.trim() }),
      });
      setApplyReferralCode('');
      await refreshWorkspace();
      setStatusMsg(
        `Referral code ${res.referralEvent?.referralCode || ''} attributed. Reward unlocks upon completing a qualifying booking.`
      );
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to apply referral code');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyReferralCode = async () => {
    const code = workspace?.currentUser.referralCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      setStatusMsg(`Share your referral code: ${code}`);
    }
  };

  const handleRotateReferralCode = async () => {
    setSubmitting(true);
    setErrMsg(null);
    try {
      const res = await apiFetch('/api/v1/referrals/code', {
        method: 'POST',
        body: JSON.stringify({ regenerate: true }),
      });
      await refreshWorkspace();
      setStatusMsg(`Referral code updated to ${res.referralCode}.`);
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to rotate referral code');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteBooking = async (bookingId: string) => {
    setSubmitting(true);
    setErrMsg(null);
    try {
      const res = await apiFetch(`/api/v1/bookings/${bookingId}/complete`, {
        method: 'POST',
      });
      await refreshWorkspace();
      const rewardNote =
        res.referralOutcome?.outcome === 'credited'
          ? ` Referral reward ${res.referralOutcome.rewardCode} (${formatPaise(res.referralOutcome.rewardPaise)}) credited.`
          : '';
      setStatusMsg(`Booking marked completed and PDF tax invoice unlocked.${rewardNote} You can now review your care staff and service.`);
      setReviewModalBookingId(bookingId);
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : 'Unable to complete booking');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFileComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrMsg(null);
    try {
      await apiFetch('/api/v1/complaints', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: workspace?.bookings[0]?.id,
          category: complaintCat,
          severity: complaintSeverity,
          description: complaintDesc,
        }),
      });
      setComplaintDesc('');
      await refreshWorkspace();
      setStatusMsg('Complaint logged. Patient Safety Check & Evidence Preservation initiated.');
    } catch (e: unknown) {
      setErrMsg(e instanceof Error ? e.message : 'Failed to log complaint');
    } finally {
      setSubmitting(false);
    }
  };

  const isOpsOrAdmin = ['operations', 'super_admin'].includes(workspace?.currentUser?.role || '');
  const completedBookings = (workspace?.bookings || []).filter((b) => b.status === 'completed');
  const unreviewedCompletedBookings = completedBookings.filter((b) => {
    const alreadyReviewed = (workspace?.reviews || []).some(
      (rev) => rev.bookingId === b.id && rev.authorUserId === workspace?.currentUser?.id
    );
    const canAuthor = b.customerUserId === workspace?.currentUser?.id || isOpsOrAdmin;
    return !alreadyReviewed && canAuthor;
  });

  const activeReviewModalBooking = reviewModalBookingId
    ? (workspace?.bookings || []).find((b) => b.id === reviewModalBookingId)
    : null;
  const activeReviewStaff = activeReviewModalBooking?.assignedStaffId
    ? marketplace.staff.find((s) => s.id === activeReviewModalBooking.assignedStaffId)
    : undefined;
  const activeReviewProvider = activeReviewModalBooking?.providerId
    ? marketplace.providers.find((p) => p.id === activeReviewModalBooking.providerId)
    : undefined;
  const activeReviewService = activeReviewModalBooking?.serviceId
    ? marketplace.services.find((s) => s.id === activeReviewModalBooking.serviceId)
    : undefined;

  const accountMobileMasked = maskMobileNumber(workspace?.currentUser?.mobile);

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      {/* Zomato-Inspired Premium Navy Care Portal Header */}
      <div className="overflow-hidden rounded-2xl bg-[#123B63] p-5 text-white shadow-md sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#D9B66F]">
              <span className="font-mono">{workspace?.currentUser.karncareId}</span>
              <span aria-hidden="true">·</span>
              <span>Customer & Authorised Family</span>
              {accountMobileMasked && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-slate-200" title="Middle 4 digits masked (PII protected)">
                    <Phone className="h-3 w-3 text-[#D9B66F]" />
                    {accountMobileMasked}
                  </span>
                </>
              )}
            </div>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-white">
              My Care & Family Hub
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl border border-[#D9B66F]/40 bg-white/10 px-4 py-2 text-xs backdrop-blur-sm">
              <span className="text-slate-200">Service Credit Balance: </span>
              <strong className="font-mono text-sm font-bold tabular-nums text-[#D9B66F]">
                {formatPaise(serviceCreditPaise)}
              </strong>
            </div>
            {!hasSignedAgreement && customerAgreement && (
              <button
                type="button"
                onClick={() => setShowAgreement(true)}
                className="rounded-xl bg-[#D9B66F] px-4 py-2 text-xs font-bold text-[#123B63] hover:bg-[#c9a55e] transition-colors whitespace-nowrap shrink-0"
              >
                E-Sign Customer Agreement {customerAgreement.version}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs: Horizontal Scrollable App Pills */}
      <div
        role="tablist"
        aria-label="Customer & Family Portal Sections"
        className="flex max-w-full items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-[#123B63]/15 bg-[#F7F9FB] p-1 w-full lg:w-fit"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'care'}
          onClick={() => setActiveTab('care')}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'care'
              ? 'bg-[#123B63] text-white shadow-sm'
              : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
          }`}
        >
          <FileText className={`h-3.5 w-3.5 ${activeTab === 'care' ? 'text-[#159B91]' : ''}`} />
          Care & Bookings
          <span className="font-mono text-[11px] opacity-80 tabular-nums">
            ({workspace?.bookings.length ?? 0})
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'insurance'}
          onClick={() => setActiveTab('insurance')}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'insurance'
              ? 'bg-[#159B91] text-white shadow-sm'
              : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          Insurance & Claims
          <span className="font-mono text-[11px] opacity-85 tabular-nums">
            ({workspace?.insurancePolicies.length ?? 0} policies · {workspace?.insuranceClaims.length ?? 0} claims)
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'medical_records'}
          onClick={() => setActiveTab('medical_records')}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'medical_records'
              ? 'bg-[#159B91] text-white shadow-sm'
              : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
          }`}
        >
          <ClipboardList className="h-3.5 w-3.5" />
          Medical Records
          <span className="font-mono text-[11px] opacity-85 tabular-nums">
            ({workspace?.medicalRecords.length ?? 0})
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'medication_reminders'}
          onClick={() => setActiveTab('medication_reminders')}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'medication_reminders'
              ? 'bg-[#159B91] text-white shadow-sm'
              : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
          }`}
        >
          <Pill className="h-3.5 w-3.5" />
          Medication Reminders
          <span className="font-mono text-[11px] opacity-85 tabular-nums">
            ({workspace?.medicationReminders.length ?? 0})
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'care_guides'}
          onClick={() => setActiveTab('care_guides')}
          className={`inline-flex min-h-[40px] items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'care_guides'
              ? 'bg-[#159B91] text-white shadow-sm'
              : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          Care Guides
        </button>
      </div>

      {activeTab === 'insurance' ? (
        <InsuranceClaimsPanel onSwitchToCareTab={() => setActiveTab('care')} />
      ) : activeTab === 'medical_records' ? (
        <MedicalRecordsPanel />
      ) : activeTab === 'medication_reminders' ? (
        <MedicationRemindersPanel />
      ) : activeTab === 'care_guides' ? (
        <CareGuidesPanel />
      ) : (
        <>
      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {statusMsg}
        </div>
      )}
      {errMsg && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          {errMsg}
        </div>
      )}

      {/* Active Bookings & 24-Hour Replacement Approvals */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <h2 className="text-lg font-semibold text-slate-900">Active & Recent Care Bookings</h2>
          <div className="divide-y divide-slate-100">
            {(workspace?.bookings || []).map((b) => {
              const staff = marketplace.staff.find((s) => s.id === b.assignedStaffId);
              const session = workspace?.dutySessions.find((d) => d.bookingId === b.id && d.status !== 'closed_by_ops');
              const startMs = b.scheduledStart ? new Date(b.scheduledStart).getTime() : NaN;
              const msUntil = Number.isFinite(startMs) ? startMs - Date.now() : -1;
              const isWithinTwoHours =
                !['completed', 'cancelled', 'disputed', 'active_duty'].includes(b.status) &&
                msUntil > 0 &&
                msUntil <= VISIT_ALERT_WINDOW_MS;
              return (
                <div key={b.id} className="py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-xs font-medium text-teal-700">
                        {b.bookingCode} · {b.is24HourDuty ? '24-Hour Continuous Duty' : `${b.shiftDurationHours || 1}h Shift / Visit`} · {b.status.replace('_', ' ').toUpperCase()}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-semibold text-[#123B63]">
                        <span>
                          {staff ? `${staff.fullName} (${staff.staffCode})` : 'Partner Service Booking'}
                        </span>
                        {staff && (
                          <VerifiedCaregiverBadge
                            category={staff.category}
                            qualification={staff.qualification}
                            experienceYears={staff.experienceYears}
                            verificationStatus={staff.verificationStatus}
                            nursingCouncilRegNo={staff.nursingCouncilRegNo}
                            language={language}
                            variant="compact"
                          />
                        )}
                      </div>
                      <div className="mt-1 text-xs text-slate-600 tabular-nums">
                        {b.address} · Scheduled:{' '}
                        {Number.isFinite(startMs)
                          ? new Date(startMs).toLocaleString([], {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : 'On request'}{' '}
                        · Attendance OTP: <strong className="font-mono text-slate-900">{b.customerOtp}</strong>
                      </div>
                      {isWithinTwoHours && (
                        <div className="mt-1 text-xs font-semibold text-amber-800 tabular-nums">
                          Reminder: Visit begins in {formatVisitCountdown(msUntil)} — keep Attendance OTP ready.
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-sm font-semibold tabular-nums text-slate-900">
                        {formatPaise(b.totalPaise)}
                      </div>
                      <div className="text-xs text-slate-500">{b.paymentStatus.toUpperCase()}</div>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                    {session && (
                      <span className="text-slate-600">
                        Check-In: {session.startOtpVerified ? 'OTP + GPS Verified' : 'Awaiting Arrival OTP'}
                      </span>
                    )}
                    {session && b.is24HourDuty && session.status === 'active' && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleRequestReplacement(session.id)}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                      >
                        Request Replacement Staff
                      </button>
                    )}
                    {!b.is24HourDuty && b.status !== 'completed' && b.status !== 'cancelled' && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleCompleteBooking(b.id)}
                        className="rounded-lg border border-teal-700 bg-white px-3 py-1.5 text-xs font-medium text-teal-800 hover:bg-teal-50"
                      >
                        Confirm Service Completed
                      </button>
                    )}
                    {b.status === 'completed' && (() => {
                      const existingRev = (workspace?.reviews || []).find(
                        (r) => r.bookingId === b.id && r.authorUserId === workspace?.currentUser?.id
                      );
                      const canReview = b.customerUserId === workspace?.currentUser?.id || isOpsOrAdmin;
                      if (existingRev) {
                        return (
                          <span className="inline-flex items-center gap-1 font-medium text-emerald-800 tabular-nums">
                            <Star className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
                            Reviewed {existingRev.rating}/5
                            {existingRev.staffRating ? ` · Staff ${existingRev.staffRating}/5` : ''}
                          </span>
                        );
                      }
                      if (canReview) {
                        return (
                          <button
                            type="button"
                            onClick={() => setReviewModalBookingId(b.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 whitespace-nowrap"
                          >
                            <Star className="h-3.5 w-3.5" />
                            Review & Rate Staff / Service
                          </button>
                        );
                      }
                      return null;
                    })()}
                  </div>
                </div>
              );
            })}
            {(workspace?.bookings || []).length === 0 && (
              <p className="py-6 text-sm text-slate-500">No bookings yet. Book verified care from the Marketplace.</p>
            )}
          </div>
        </div>

        {/* 24-Hour Replacement Approval Queue */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <h2 className="text-lg font-semibold text-slate-900">24-Hour Replacement & Handover Confirmations</h2>
          <p className="text-xs text-slate-600">
            For 24-hour duties, customer approval and handover confirmation are required before Operations closes the assignment.
          </p>
          <div className="divide-y divide-slate-100">
            {(workspace?.replacementRequests || []).map((rep) => {
              const proposed = marketplace.staff.find((s) => s.id === rep.proposedStaffId);
              return (
                <div key={rep.id} className="py-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-semibold text-slate-900">{rep.ticketCode}</span>
                    <span className="font-medium text-amber-700">{rep.status.replace('_', ' ').toUpperCase()}</span>
                  </div>
                  <p className="mt-1 text-slate-600">{rep.reason}</p>
                  {proposed && (
                    <div className="mt-2 rounded-xl border border-slate-200 bg-[#F7F9FB] p-3">
                      <div className="flex flex-wrap items-center gap-2 font-medium text-[#123B63]">
                        <span>Proposed Relief: {proposed.fullName} ({proposed.staffCode})</span>
                        <VerifiedCaregiverBadge
                          category={proposed.category}
                          qualification={proposed.qualification}
                          experienceYears={proposed.experienceYears}
                          verificationStatus={proposed.verificationStatus}
                          nursingCouncilRegNo={proposed.nursingCouncilRegNo}
                          language={language}
                          variant="compact"
                        />
                      </div>
                      <div className="mt-1 text-slate-600">
                        Languages: {proposed.languages.join(', ')}
                      </div>
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    {rep.proposedStaffId && !rep.customerApproved && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleReplacementAction(rep.id, 'customer_approve')}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#159B91] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0F766E] transition-colors"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve Proposed Staff
                      </button>
                    )}
                    {rep.customerApproved && !rep.handoverCompleted && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleReplacementAction(rep.id, 'staff_accept_handover')}
                        className="min-h-[38px] rounded-xl bg-[#123B63] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0f3152] transition-colors"
                      >
                        Confirm Safe Handover Checklist
                      </button>
                    )}
                    {rep.status === 'closed' && (
                      <span className="text-emerald-700 font-medium">Handover Confirmed & Closed by Ops</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Itemised Tax Invoices & Downloadable PDF Generator */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-teal-700" />
              <h2 className="text-lg font-semibold text-slate-900">
                Completed Service Invoices & GST Tax Breakdown (PDF)
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Transparent itemisation of primary care fees, travel allowances, Karncare platform facilitation fees, service credit discounts, and Karnataka GST (CGST + SGST).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setInvoiceFilter('completed')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  invoiceFilter === 'completed'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Completed Services ({completedInvoiceCount})
              </button>
              <button
                type="button"
                onClick={() => setInvoiceFilter('all')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  invoiceFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Invoices ({enrichedInvoices.length})
              </button>
            </div>

            <button
              type="button"
              disabled={completedInvoiceCount === 0}
              onClick={handleExportBillingHistoryPdf}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export Billing History (PDF)
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 pr-4">Invoice & Completed Service</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 pr-4 text-right">Service Fee</th>
                <th className="py-2 pr-4 text-right">Travel Fee</th>
                <th className="py-2 pr-4 text-right">Platform Fee</th>
                <th className="py-2 pr-4 text-right">Discount</th>
                <th className="py-2 pr-4 text-right">GST (CGST + SGST)</th>
                <th className="py-2 pr-4 text-right">Total Paid</th>
                <th className="py-2 text-right">Invoice Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {displayedInvoices.map((item) => {
                const { inv, booking, isCompleted, serviceDescription, providerOrStaffLabel, taxSummary } = item;
                return (
                  <tr key={inv.id}>
                    <td className="py-3 pr-4">
                      <div className="font-mono font-semibold text-slate-900">
                        {inv.invoiceNumber}
                        {booking ? ` · ${booking.bookingCode}` : ''}
                      </div>
                      <div className="mt-0.5 font-medium text-slate-800">{serviceDescription}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        {providerOrStaffLabel} · GSTIN {inv.issuerGstin || '29AAKCK4829L1Z5'}
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`font-semibold ${
                          isCompleted ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {(booking?.status || 'completed').replace(/_/g, ' ').toUpperCase()}
                      </span>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                        {new Date(inv.issuedAt).toLocaleDateString('en-IN')}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-900">
                      {formatPaise(inv.serviceFeePaise)}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono tabular-nums text-slate-700">
                      {formatPaise(inv.travelFeePaise)}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono font-medium tabular-nums text-teal-800">
                      {formatPaise(inv.platformFeePaise)}
                    </td>
                    <td className="py-3 pr-4 text-right font-mono tabular-nums text-emerald-700">
                      {inv.discountPaise > 0 ? `-${formatPaise(inv.discountPaise)}` : '₹0'}
                    </td>
                    <td className="py-3 pr-4 text-right">
                      <div className="font-mono font-medium tabular-nums text-slate-900">
                        {formatPaise(inv.gstPaise)}
                      </div>
                      <div className="font-mono text-[10px] tabular-nums text-slate-500">
                        {inv.gstPaise > 0
                          ? `CGST ${formatPaise(taxSummary.cgstPaise)} + SGST ${formatPaise(taxSummary.sgstPaise)}`
                          : 'Healthcare Exempt (0%)'}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {formatPaise(inv.totalPaise)}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewInvoiceId(inv.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-800 hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5 text-teal-700" />
                          Tax Details
                        </button>
                        {isCompleted ? (
                          <button
                            type="button"
                            onClick={() => handleDownloadInvoicePdf(item)}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-teal-800"
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download PDF
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">PDF on Completion</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {displayedInvoices.length === 0 && (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No completed service invoices found yet. Complete an active shift or switch to All Invoices to view active booking receipts.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Patient & Family Access Form */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-[#0F766E]" />
              <h2 className="font-display text-lg font-bold text-[#123B63]">
                Patient Profiles & Authorised Family Access
              </h2>
            </div>
            <span className="text-[11px] text-slate-500">
              Middle 4 digits masked (XXXX) for PII protection
            </span>
          </div>
          <div className="mt-3 space-y-2 text-xs text-slate-600">
            {(workspace?.patients || []).map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-[#F7F9FB] p-3"
              >
                <div>
                  <div className="font-semibold text-[#123B63]">
                    {p.patientName} · {p.age} yrs · {p.gender}
                  </div>
                  <div className="mt-0.5 text-slate-600">
                    {p.address} · Emergency:{' '}
                    <span className="font-mono text-slate-800">
                      {maskMobileNumber(p.emergencyContactPhone) || 'Not provided'}
                    </span>
                  </div>
                </div>
                <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500">
                  PII Protected
                </span>
              </div>
            ))}
            {(workspace?.familyAccess || []).map((fa) => (
              <div
                key={fa.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-teal-200/70 bg-teal-50/40 px-3 py-2.5"
              >
                <div>
                  <span className="font-semibold text-[#123B63]">{fa.familyMemberName}</span>{' '}
                  <span className="text-slate-500">({fa.relationship})</span> · Mobile:{' '}
                  <span className="font-mono text-slate-800">
                    {maskMobileNumber(fa.familyMemberMobile) || 'Not provided'}
                  </span>
                </div>
                <span className="rounded-md border border-teal-200 bg-white px-2 py-0.5 text-[10px] font-medium text-teal-700">
                  PII Protected
                </span>
              </div>
            ))}
          </div>
          <form onSubmit={handleCreatePatient} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <input
              type="text"
              required
              placeholder="Patient Full Name"
              value={patientName}
              onChange={(e) => setPatientName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="flex gap-2">
              <input
                type="number"
                placeholder="Age"
                value={age}
                onChange={(e) => setAge(e.target.value)}
                className="w-20 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option>Female</option>
                <option>Male</option>
              </select>
              <select
                value={locality}
                onChange={(e) => setLocality(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option>Indiranagar</option>
                <option>Koramangala</option>
                <option>Jayanagar</option>
                <option>Whitefield</option>
              </select>
            </div>
            <input
              type="text"
              required
              placeholder="Patient Home Address (Bengaluru)"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
            />
            <input
              type="text"
              placeholder="Authorised Family Member Name (Optional)"
              value={familyName}
              onChange={(e) => setFamilyName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="text"
              placeholder="Family Mobile / Emergency Phone"
              value={familyMobile || emergencyPhone}
              onChange={(e) => {
                setFamilyMobile(e.target.value);
                setEmergencyPhone(e.target.value);
              }}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#123B63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] transition-colors sm:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" /> Save Patient & Family Authorisation
            </button>
          </form>
        </div>

      {/* Referrals, Complaints & Reviews */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Customer Referrals */}
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-teal-700" />
            <h3 className="text-base font-semibold text-slate-900">Customer Referral Engine</h3>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            <div>
              Your Code:{' '}
              <strong className="font-mono text-slate-900">{workspace?.currentUser.referralCode}</strong>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyReferralCode}
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              >
                <Copy className="h-3 w-3" />
                {copiedCode ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleRotateReferralCode}
                title="Rotate referral code (allowed before first tracked referral)"
                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                <RefreshCw className="h-3 w-3" />
                Rotate
              </button>
            </div>
          </div>
          {!workspace?.currentUser?.referredByCode ? (
            <form onSubmit={handleApplyReferralCode} className="mt-2.5 flex gap-2">
              <input
                type="text"
                placeholder="Have a referral code? (e.g. KRN-...)"
                value={applyReferralCode}
                onChange={(e) => setApplyReferralCode(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs uppercase"
              />
              <button
                type="submit"
                disabled={submitting || !applyReferralCode.trim()}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50"
              >
                Apply
              </button>
            </form>
          ) : (
            <div className="mt-1 text-[11px] text-emerald-700">
              Attributed via code <span className="font-mono font-semibold">{workspace.currentUser.referredByCode}</span>
            </div>
          )}
          <form onSubmit={handleCreateReferral} className="mt-3 flex gap-2">
            <input
              type="text"
              required
              placeholder="Referred Customer Name"
              value={refereeName}
              onChange={(e) => setRefereeName(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[38px] rounded-xl bg-[#159B91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] transition-colors"
            >
              Refer
            </button>
          </form>
          <div className="mt-4 divide-y divide-slate-100 text-xs">
            {(workspace?.referralEvents || []).slice(0, 4).map((r) => (
              <div key={r.id} className="py-2">
                <div className="flex justify-between font-medium text-slate-800">
                  <span>{r.refereeName}</span>
                  <span className="font-mono tabular-nums">{formatPaise(r.rewardPaise)}</span>
                </div>
                <div className="text-slate-500">
                  {r.status.replace('_', ' ').toUpperCase()}
                  {r.rejectionReason ? ` · ${r.rejectionReason}` : ''}
                </div>
              </div>
            ))}
          </div>
          {(workspace?.referralRewards || []).length > 0 && (
            <div className="mt-3 border-t border-slate-200 pt-3">
              <div className="text-[11px] font-semibold text-slate-700">Credited Referral Rewards</div>
              <div className="mt-1.5 space-y-1 text-[11px]">
                {(workspace?.referralRewards || []).slice(0, 3).map((rw) => (
                  <div key={rw.id} className="flex justify-between text-emerald-800">
                    <span className="font-mono">{rw.rewardCode} · {rw.status.toUpperCase()}</span>
                    <span className="font-mono font-semibold tabular-nums">+{formatPaise(rw.grossRewardPaise)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Complaint Submission */}
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center gap-2">
            <MessageSquareWarning className="h-4 w-4 text-amber-700" />
            <h3 className="text-base font-semibold text-slate-900">Submit Care Complaint</h3>
          </div>
          <form onSubmit={handleFileComplaint} className="mt-3 space-y-2.5">
            <select
              value={complaintCat}
              onChange={(e) => setComplaintCat(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option>Punctuality & Shift Arrival Delay</option>
              <option>Care Instruction Deviation</option>
              <option>Unauthorised Collection Attempt</option>
              <option>Safety / Conduct Escalation</option>
            </select>
            <select
              value={complaintSeverity}
              onChange={(e) => setComplaintSeverity(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="standard">Standard Review</option>
              <option value="serious_violation">Serious Violation (Immediate Safety Check)</option>
            </select>
            <textarea
              rows={2}
              required
              placeholder="Describe the incident factually..."
              value={complaintDesc}
              onChange={(e) => setComplaintDesc(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] w-full rounded-xl bg-[#123B63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] transition-colors"
            >
              Log Complaint (Due-Process Workflow)
            </button>
          </form>
        </div>

        {/* Verified Post-Completion Reviews & Ratings */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Star className="h-4 w-4 text-teal-700" />
              <h3 className="text-base font-semibold text-slate-900">Verified Reviews & Ratings</h3>
            </div>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {workspace?.reviews.length ?? 0} submitted
            </span>
          </div>

          {unreviewedCompletedBookings.length > 0 ? (
            <div className="space-y-2 rounded-lg border border-teal-200 bg-teal-50/70 p-3 text-xs">
              <div className="font-semibold text-teal-950">
                Completed Services Awaiting Your Feedback ({unreviewedCompletedBookings.length})
              </div>
              <div className="space-y-2">
                {unreviewedCompletedBookings.slice(0, 3).map((b) => {
                  const staff = marketplace.staff.find((s) => s.id === b.assignedStaffId);
                  const service = marketplace.services.find((s) => s.id === b.serviceId);
                  return (
                    <div
                      key={b.id}
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-teal-200/70 pt-2 first:border-t-0 first:pt-0"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-900">{b.bookingCode}</div>
                        <div className="truncate text-[11px] text-slate-700">
                          {staff ? `${staff.fullName} · ` : ''}
                          {service?.title || `${b.shiftDurationHours || 1}h Care Service`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReviewModalBookingId(b.id)}
                        className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
                      >
                        Rate Staff & Service
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Reviews unlock automatically once a care booking is marked as completed.
            </p>
          )}

          <div className="divide-y divide-slate-100 text-xs">
            {(workspace?.reviews || []).slice(0, 4).map((rev) => {
              const booking = workspace?.bookings.find((b) => b.id === rev.bookingId);
              const staff = rev.staffId
                ? marketplace.staff.find((s) => s.id === rev.staffId)
                : undefined;
              const service = rev.serviceId
                ? marketplace.services.find((s) => s.id === rev.serviceId)
                : undefined;
              const provider = rev.providerId
                ? marketplace.providers.find((p) => p.id === rev.providerId)
                : undefined;

              return (
                <div key={rev.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      {booking?.bookingCode || 'COMPLETED VISIT'}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-700 tabular-nums">
                      <Star className="h-3 w-3 fill-amber-500 text-amber-500" />
                      {rev.rating}/5
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-medium text-slate-800">
                    {staff
                      ? `${staff.fullName} (${staff.staffCode})`
                      : provider
                        ? provider.name
                        : 'Care Service'}{' '}
                    · {service?.title || booking?.bookingType?.replace(/_/g, ' ') || 'Healthcare Visit'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                    {rev.staffRating ? `Staff ${rev.staffRating}/5 · ` : ''}
                    Service {rev.serviceRating}/5 · Punctuality {rev.punctualityRating}/5
                  </div>
                  {Array.isArray(rev.reviewTags) && rev.reviewTags.length > 0 && (
                    <div className="mt-1 text-[11px] text-teal-800">
                      {rev.reviewTags.join(' · ')}
                    </div>
                  )}
                  {rev.comment && <p className="mt-1 text-slate-700">{rev.comment}</p>}
                </div>
              );
            })}
            {(workspace?.reviews || []).length === 0 && (
              <p className="py-3 text-slate-500">No verified reviews submitted yet.</p>
            )}
          </div>
        </div>
      </div>
        </>
      )}

      {activeReviewModalBooking && (
        <ReviewRatingModal
          booking={activeReviewModalBooking}
          staff={activeReviewStaff}
          provider={activeReviewProvider}
          service={activeReviewService}
          onClose={() => setReviewModalBookingId(null)}
          onSubmitted={(bookingCode) => {
            setReviewModalBookingId(null);
            setStatusMsg(`Verified review & rating published for ${bookingCode}.`);
          }}
        />
      )}

      {showAgreement && customerAgreement && (
        <AgreementModal
          agreement={customerAgreement}
          onClose={() => setShowAgreement(false)}
          onAccepted={() => setShowAgreement(false)}
        />
      )}

      {/* Itemised Tax & Platform Fee Breakdown Preview Modal */}
      {selectedInvoiceItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <div className="font-mono text-xs font-semibold text-teal-700">
                  {selectedInvoiceItem.inv.invoiceNumber} · GSTIN {selectedInvoiceItem.inv.issuerGstin || '29AAKCK4829L1Z5'}
                </div>
                <h3 className="mt-0.5 text-base font-bold text-slate-900">
                  Itemised Tax & Platform Fee Breakdown
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewInvoiceId(null)}
                className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
                aria-label="Close invoice breakdown"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-6 py-5 text-xs">
              <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">ISSUER & PLACE OF SUPPLY</div>
                  <div className="mt-1 font-semibold text-slate-900">{selectedInvoiceItem.inv.issuerName}</div>
                  <div className="mt-0.5 text-slate-600">Karnataka (State Code 29) · Bengaluru</div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-slate-500">BOOKING & SERVICE STATUS</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900">
                    {selectedInvoiceItem.booking?.bookingCode || selectedInvoiceItem.inv.bookingId} ·{' '}
                    {(selectedInvoiceItem.booking?.status || 'completed').replace(/_/g, ' ').toUpperCase()}
                  </div>
                  <div className="mt-0.5 text-slate-600">{selectedInvoiceItem.serviceDescription}</div>
                </div>
              </div>

              <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                <div className="flex items-center justify-between px-4 py-2.5">
                  <div>
                    <div className="font-medium text-slate-900">Primary Care / Supply Service Fee</div>
                    <div className="text-[11px] text-slate-500">{selectedInvoiceItem.providerOrStaffLabel}</div>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {formatPaise(selectedInvoiceItem.inv.serviceFeePaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <div>
                    <div className="font-medium text-slate-900">Travel & Site Dispatch Allowance</div>
                    <div className="text-[11px] text-slate-500">SAC 9964 · Bengaluru transit coverage</div>
                  </div>
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatPaise(selectedInvoiceItem.inv.travelFeePaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between bg-teal-50/40 px-4 py-2.5">
                  <div>
                    <div className="font-medium text-teal-900">Karncare Platform Facilitation Fee</div>
                    <div className="text-[11px] text-teal-700">SAC 998599 · OTP/GPS attendance & Ops coordination</div>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-teal-900">
                    {formatPaise(selectedInvoiceItem.inv.platformFeePaise)}
                  </span>
                </div>
                {selectedInvoiceItem.inv.discountPaise > 0 && (
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <div className="font-medium text-emerald-800">Service Credit / Referral Discount</div>
                    <span className="font-mono font-semibold tabular-nums text-emerald-700">
                      -{formatPaise(selectedInvoiceItem.inv.discountPaise)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between bg-slate-50 px-4 py-2.5">
                  <span className="font-medium text-slate-700">Pre-Tax Subtotal</span>
                  <span className="font-mono font-medium tabular-nums text-slate-900">
                    {formatPaise(selectedInvoiceItem.taxSummary.preTaxSubtotalPaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2">
                  <span className="text-slate-600">Central GST (CGST · 50%)</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatPaise(selectedInvoiceItem.taxSummary.cgstPaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2">
                  <span className="text-slate-600">State GST (SGST · 50% Karnataka)</span>
                  <span className="font-mono tabular-nums text-slate-900">
                    {formatPaise(selectedInvoiceItem.taxSummary.sgstPaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-2.5">
                  <span className="font-medium text-slate-800">
                    Total Tax (GST · {selectedInvoiceItem.taxSummary.effectiveGstPercent}% effective)
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">
                    {formatPaise(selectedInvoiceItem.inv.gstPaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between bg-[#123B63] px-4 py-3 text-white">
                  <span className="font-semibold">GRAND TOTAL PAID ({selectedInvoiceItem.inv.paymentStatus.toUpperCase()})</span>
                  <span className="font-mono text-sm font-bold tabular-nums">
                    {formatPaise(selectedInvoiceItem.inv.totalPaise)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[11px] text-slate-500">
                  {selectedInvoiceItem.isCompleted
                    ? 'Ready for official PDF tax invoice download.'
                    : 'Official PDF tax invoice unlocks once service duty is marked completed.'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPreviewInvoiceId(null)}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={!selectedInvoiceItem.isCompleted}
                    onClick={() => handleDownloadInvoicePdf(selectedInvoiceItem)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#159B91] px-4 py-2 text-xs font-medium text-white hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download PDF Invoice
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Real-Time Care Coordinator Chat Corner Widget */}
      <CareCoordinatorChatWidget />
    </div>
  );
};
