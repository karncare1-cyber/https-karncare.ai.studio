import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { INSURANCE_COVERAGE_CATALOG, formatPaise } from '../types/karncare.ts';

interface InsuranceClaimsPanelProps {
  onSwitchToCareTab?: () => void;
}

const INSURER_PRESETS = [
  'Star Health & Allied Insurance',
  'HDFC ERGO Health Insurance',
  'Niva Bupa Health Insurance',
  'ICICI Lombard Health',
  'Care Health Insurance',
  'United India / PSU Mediclaim',
];

const TPA_OPTIONS = [
  'Medi Assist TPA',
  'Paramount Health Services TPA',
  'MDIndia Health Insurance TPA',
  'Vidal Health TPA',
  'FHPL (Family Health Plan)',
  'In-House Insurer Cashless Desk',
];

const CLAIM_TYPE_OPTIONS = [
  { value: 'domiciliary_nursing', label: 'Domiciliary Home Nursing & Shift Care' },
  { value: 'post_hospitalization', label: 'Post-Hospitalization Recovery Benefit' },
  { value: 'cashless_reimbursement', label: 'Cashless / Reimbursement Tax Claim' },
  { value: 'medical_equipment', label: 'Prescribed Medical Equipment Rental' },
  { value: 'emergency_transport', label: 'Emergency Ambulance Transport Cover' },
];

function maskPolicyNumber(raw: string): string {
  const cleaned = raw.trim();
  if (cleaned.length <= 4) return cleaned;
  return `${'•'.repeat(Math.max(4, cleaned.length - 4))}${cleaned.slice(-4)}`;
}

export const InsuranceClaimsPanel: React.FC<InsuranceClaimsPanelProps> = ({
  onSwitchToCareTab,
}) => {
  const { workspace, marketplace, apiFetch, refreshWorkspace } = useAuth();

  const policies = workspace?.insurancePolicies || [];
  const claims = workspace?.insuranceClaims || [];
  const bookings = workspace?.bookings || [];
  const invoices = workspace?.invoices || [];
  const patients = workspace?.patients || [];
  const familyList = workspace?.familyAccess || [];
  const currentUser = workspace?.currentUser;
  const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentUser?.role || '');

  // Default policy dates: today -> +1 year
  const todayStr = new Date().toISOString().slice(0, 10);
  const nextYearDate = new Date();
  nextYearDate.setFullYear(nextYearDate.getFullYear() + 1);
  const nextYearStr = nextYearDate.toISOString().slice(0, 10);

  // Policy linking form state
  const [insurerName, setInsurerName] = useState(INSURER_PRESETS[0]);
  const [planName, setPlanName] = useState('Optima Restore / Senior Care Floater');
  const [policyNumber, setPolicyNumber] = useState('');
  const [memberId, setMemberId] = useState('');
  const [tpaName, setTpaName] = useState(TPA_OPTIONS[0]);
  const [patientId, setPatientId] = useState('');
  const [coverageLimitInr, setCoverageLimitInr] = useState('500000');
  const [validFrom, setValidFrom] = useState(todayStr);
  const [validUntil, setValidUntil] = useState(nextYearStr);
  const [coveredCategories, setCoveredCategories] = useState<string[]>([
    'shift_care',
    'one_time_visit',
    'package',
    'equipment_rental',
    'ambulance',
  ]);

  // Selected policy & Claim form state
  const [selectedPolicyId, setSelectedPolicyId] = useState<string>('');
  const [selectedBookingId, setSelectedBookingId] = useState<string>('');
  const [claimType, setClaimType] = useState<string>('domiciliary_nursing');
  const [claimedAmountInr, setClaimedAmountInr] = useState<string>('');
  const [diagnosisSummary, setDiagnosisSummary] = useState<string>('');

  const [submittingPolicy, setSubmittingPolicy] = useState(false);
  const [submittingClaim, setSubmittingClaim] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const activePolicy = useMemo(() => {
    if (selectedPolicyId) {
      const found = policies.find((p) => p.id === selectedPolicyId);
      if (found) return found;
    }
    return policies.find((p) => p.verificationStatus !== 'expired') || policies[0] || null;
  }, [policies, selectedPolicyId]);

  // Bookings eligible for digital claim by the signed-in user
  const claimableCompletedBookings = useMemo(() => {
    const claimedBookingIds = new Set(
      claims.filter((c) => c.status !== 'rejected').map((c) => c.bookingId)
    );
    return bookings.filter((b) => {
      if (b.status !== 'completed') return false;
      if (claimedBookingIds.has(b.id)) return false;
      const isFamily =
        b.patientId &&
        familyList.some((f) => f.patientId === b.patientId && f.ownerUserId === currentUser?.id);
      return b.customerUserId === currentUser?.id || isFamily || isOpsOrAdmin;
    });
  }, [bookings, claims, familyList, currentUser?.id, isOpsOrAdmin]);

  const activeBookingForClaim = useMemo(() => {
    if (selectedBookingId) {
      const found = claimableCompletedBookings.find((b) => b.id === selectedBookingId);
      if (found) return found;
    }
    return claimableCompletedBookings[0] || null;
  }, [claimableCompletedBookings, selectedBookingId]);

  const effectiveClaimAmountInr = useMemo(() => {
    if (claimedAmountInr.trim() !== '') return claimedAmountInr;
    if (!activeBookingForClaim) return '';
    return String(Math.round(activeBookingForClaim.totalPaise / 100));
  }, [claimedAmountInr, activeBookingForClaim]);

  const totalRemainingPaise = policies
    .filter((p) => p.verificationStatus !== 'expired')
    .reduce((sum, p) => sum + p.remainingLimitPaise, 0);

  const totalApprovedPaise = claims
    .filter((c) => ['approved', 'settled'].includes(c.status))
    .reduce((sum, c) => sum + c.approvedAmountPaise, 0);

  const toggleCategory = (cat: string) => {
    setCoveredCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };

  const handleLinkPolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingPolicy(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const limitInrNum = Number(coverageLimitInr);
      const coverageLimitPaise = Math.round(limitInrNum * 100);
      const res = await apiFetch('/api/v1/insurance/policies', {
        method: 'POST',
        body: JSON.stringify({
          insurerName,
          planName,
          policyNumber,
          memberId,
          tpaName,
          patientId: patientId || null,
          coverageLimitPaise,
          coveredCategories,
          validFrom,
          validUntil,
        }),
      });
      await refreshWorkspace();
      if (res?.policy?.id) {
        setSelectedPolicyId(res.policy.id);
      }
      setPolicyNumber('');
      setMemberId('');
      setStatusMsg(
        `Health insurance policy ${res?.policy?.policyCode || ''} (${insurerName}) verified and linked.`
      );
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to link insurance policy.');
    } finally {
      setSubmittingPolicy(false);
    }
  };

  const handleInitiateClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePolicy || !activeBookingForClaim) return;
    setSubmittingClaim(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const amountPaise = Math.round(Number(effectiveClaimAmountInr) * 100);
      const res = await apiFetch('/api/v1/insurance/claims', {
        method: 'POST',
        body: JSON.stringify({
          policyId: activePolicy.id,
          bookingId: activeBookingForClaim.id,
          claimType,
          diagnosisOrCareSummary: diagnosisSummary,
          claimedAmountPaise: amountPaise,
        }),
      });
      await refreshWorkspace();
      setSelectedBookingId('');
      setClaimedAmountInr('');
      setDiagnosisSummary('');
      setStatusMsg(
        `Digital claim ${res?.claim?.claimCode || ''} initiated (${res?.claim?.tpaReference || 'TPA queued'}) for completed session ${activeBookingForClaim.bookingCode}.`
      );
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Unable to initiate digital claim.');
    } finally {
      setSubmittingClaim(false);
    }
  };

  const selectedBookingCovered =
    activePolicy && activeBookingForClaim
      ? activePolicy.coveredCategories.includes(activeBookingForClaim.bookingType)
      : false;

  return (
    <div className="space-y-6">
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

      {/* Top Metrics Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Linked Health Insurance Policies</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {policies.length}
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-teal-800">
              Balance {formatPaise(totalRemainingPaise)}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Cashless & reimbursement TPA verification ready
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Eligible Completed Care Sessions</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {claimableCompletedBookings.length}
            </span>
            <span className="text-xs font-medium text-slate-600">
              Ready for Digital Claim
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Only completed bookings with GST tax receipts qualify
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Submitted & Settled Claims</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {claims.length}
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-emerald-700">
              Approved {formatPaise(totalApprovedPaise)}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Real-time TPA desk & Operations settlement status
          </div>
        </div>
      </div>

      {/* Section 1: Link Health Insurance Policy + Covered Services Matrix */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Link Health Insurance Policy Form */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <ShieldCheck className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-semibold text-slate-900">Link Health Insurance Policy</h2>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Connect your active insurer e-card and TPA details to unlock digital claim filing for completed home care and ambulance sessions.
          </p>

          <form onSubmit={handleLinkPolicy} className="mt-4 space-y-3 text-xs">
            <div>
              <label className="mb-1 block font-medium text-slate-700">Insurance Provider</label>
              <select
                value={insurerName}
                onChange={(e) => setInsurerName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              >
                {INSURER_PRESETS.map((ins) => (
                  <option key={ins} value={ins}>
                    {ins}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Plan Name</label>
                <input
                  type="text"
                  required
                  value={planName}
                  onChange={(e) => setPlanName(e.target.value)}
                  placeholder="e.g. Optima Restore"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">TPA Partner</label>
                <select
                  value={tpaName}
                  onChange={(e) => setTpaName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  {TPA_OPTIONS.map((tpa) => (
                    <option key={tpa} value={tpa}>
                      {tpa}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Policy Number</label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={policyNumber}
                  onChange={(e) => setPolicyNumber(e.target.value.toUpperCase())}
                  placeholder="e.g. SH-BLR-882419"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Member / Card ID (Optional)</label>
                <input
                  type="text"
                  value={memberId}
                  onChange={(e) => setMemberId(e.target.value.toUpperCase())}
                  placeholder="e.g. MA-904218"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Annual Sum Insured (INR)</label>
                <input
                  type="number"
                  required
                  min={25000}
                  max={5000000}
                  step={10000}
                  value={coverageLimitInr}
                  onChange={(e) => setCoverageLimitInr(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Insured Patient Profile</label>
                <select
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  <option value="">Account Holder / Family Floater</option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.patientName} ({p.age}y)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Valid From</label>
                <input
                  type="date"
                  required
                  value={validFrom}
                  onChange={(e) => setValidFrom(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Valid Until</label>
                <input
                  type="date"
                  required
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block font-medium text-slate-700">
                Covered Care Categories on Policy
              </label>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {INSURANCE_COVERAGE_CATALOG.map((item) => {
                  const checked = coveredCategories.includes(item.category);
                  return (
                    <label
                      key={item.category}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] transition-colors ${
                        checked
                          ? 'border-teal-700 bg-teal-50/70 text-teal-950'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCategory(item.category)}
                        className="accent-teal-700"
                      />
                      <span className="truncate font-medium">
                        {item.category.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={submittingPolicy || coveredCategories.length === 0}
              className="w-full rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {submittingPolicy ? 'Verifying & Linking Policy...' : 'Verify & Link Health Policy'}
            </button>
          </form>
        </div>

        {/* Linked Policies + Covered Services Eligibility Matrix */}
        <div className="space-y-6 lg:col-span-7">
          {/* Linked Policies */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Your Linked Insurance Policies</h2>
                <p className="text-xs text-slate-600">
                  Select a policy below to inspect its covered home healthcare services and claim balance.
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                {policies.length} linked
              </span>
            </div>

            {policies.length === 0 ? (
              <div className="py-6 text-xs text-slate-500">
                No health insurance policy linked yet. Add your insurer and policy number on the left to check coverage and initiate digital claims.
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {policies.map((pol) => {
                  const isSelected = activePolicy?.id === pol.id;
                  const usedPaise = Math.max(0, pol.coverageLimitPaise - pol.remainingLimitPaise);
                  const remainingPct =
                    pol.coverageLimitPaise > 0
                      ? Math.round((pol.remainingLimitPaise / pol.coverageLimitPaise) * 100)
                      : 0;
                  const linkedPatient = pol.patientId
                    ? patients.find((p) => p.id === pol.patientId)
                    : null;

                  return (
                    <button
                      key={pol.id}
                      type="button"
                      onClick={() => setSelectedPolicyId(pol.id)}
                      className={`w-full rounded-xl border p-4 text-left transition-colors ${
                        isSelected
                          ? 'border-teal-700 bg-teal-50/40'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-teal-800">
                            <span className="font-semibold">{pol.policyCode}</span>
                            <span>·</span>
                            <span>{maskPolicyNumber(pol.policyNumber)}</span>
                            <span>·</span>
                            <span>{pol.tpaName}</span>
                          </div>
                          <div className="mt-1 text-sm font-semibold text-slate-900">
                            {pol.insurerName} — {pol.planName}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-600 tabular-nums">
                            Insured: {linkedPatient ? linkedPatient.patientName : 'Account Holder / Family Floater'} · Valid {pol.validFrom} to {pol.validUntil}
                          </div>
                        </div>

                        <div className="text-right">
                          <span
                            className={`font-mono text-[11px] font-semibold uppercase ${
                              pol.verificationStatus === 'verified'
                                ? 'text-emerald-700'
                                : pol.verificationStatus === 'expired'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {pol.verificationStatus.replace(/_/g, ' ')}
                          </span>
                          <div className="mt-1 font-mono text-xs font-semibold tabular-nums text-slate-900">
                            {formatPaise(pol.remainingLimitPaise)} left
                          </div>
                          <div className="font-mono text-[11px] tabular-nums text-slate-500">
                            of {formatPaise(pol.coverageLimitPaise)} ({remainingPct}%)
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full bg-teal-700 transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, remainingPct))}%` }}
                        />
                      </div>
                      {usedPaise > 0 && (
                        <div className="mt-1 font-mono text-[10px] tabular-nums text-slate-500">
                          Utilized across approved/settled claims: {formatPaise(usedPaise)}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Covered Services Matrix */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Covered Care Services & Required Documents
                </h2>
                <p className="text-xs text-slate-600">
                  {activePolicy
                    ? `Eligibility checked against ${activePolicy.insurerName} (${activePolicy.policyCode})`
                    : 'Link a health policy to check category-wise coverage eligibility.'}
                </p>
              </div>
            </div>

            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {INSURANCE_COVERAGE_CATALOG.map((item) => {
                const isCovered = activePolicy
                  ? activePolicy.coveredCategories.includes(item.category)
                  : null;
                return (
                  <div
                    key={item.category}
                    className="flex flex-wrap items-start justify-between gap-3 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900">{item.label}</div>
                      <div className="mt-0.5 text-[11px] text-teal-800">{item.coverageRate}</div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        Docs: {item.requiredDocs}
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      {isCovered === null ? (
                        <span className="font-mono text-[11px] font-medium text-slate-400">
                          LINK POLICY
                        </span>
                      ) : isCovered ? (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          COVERED
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-slate-500">
                          <XCircle className="h-3.5 w-3.5 text-slate-400" />
                          NOT IN PLAN
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: Initiate Digital Claim + Digital Claims Tracker */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Initiate Digital Claim */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <ClipboardCheck className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Initiate Digital Claim (Completed Sessions)
            </h2>
          </div>

          {policies.length === 0 ? (
            <p className="mt-4 text-xs text-slate-600">
              Link an active health insurance policy above before initiating a digital claim.
            </p>
          ) : claimableCompletedBookings.length === 0 ? (
            <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
              <div className="font-semibold text-slate-900">
                No completed care sessions awaiting a digital claim on your account.
              </div>
              <p className="text-slate-600">
                Once you book a service from the Marketplace and mark it completed in the Care & Bookings tab, its GST tax invoice unlocks automatically for insurance claim filing.
              </p>
              {onSwitchToCareTab && (
                <button
                  type="button"
                  onClick={onSwitchToCareTab}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap"
                >
                  Go to Care & Bookings
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ) : (
            <form onSubmit={handleInitiateClaim} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Selected Insurance Policy</label>
                <select
                  value={activePolicy?.id || ''}
                  onChange={(e) => setSelectedPolicyId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  {policies.map((pol) => (
                    <option key={pol.id} value={pol.id}>
                      {pol.policyCode} · {pol.insurerName} ({formatPaise(pol.remainingLimitPaise)} left)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">Completed Care Session</label>
                <select
                  value={activeBookingForClaim?.id || ''}
                  onChange={(e) => {
                    setSelectedBookingId(e.target.value);
                    setClaimedAmountInr('');
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  {claimableCompletedBookings.map((b) => {
                    const staff = b.assignedStaffId
                      ? marketplace.staff.find((s) => s.id === b.assignedStaffId)
                      : null;
                    return (
                      <option key={b.id} value={b.id}>
                        {b.bookingCode} · {b.bookingType.replace(/_/g, ' ')} ·{' '}
                        {staff ? `${staff.fullName} · ` : ''}
                        {formatPaise(b.totalPaise)}
                      </option>
                    );
                  })}
                </select>
              </div>

              {activeBookingForClaim && activePolicy && !selectedBookingCovered && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  Selected policy ({activePolicy.policyCode}) does not include{' '}
                  <strong>{activeBookingForClaim.bookingType.replace(/_/g, ' ')}</strong> coverage. Select a different policy or booking.
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Claim Benefit Type</label>
                  <select
                    value={claimType}
                    onChange={(e) => setClaimType(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                  >
                    {CLAIM_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    Claim Amount (INR)
                    {activeBookingForClaim ? ` · Max ${formatPaise(activeBookingForClaim.totalPaise)}` : ''}
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={
                      activeBookingForClaim
                        ? Math.max(1, Math.round(activeBookingForClaim.totalPaise / 100))
                        : undefined
                    }
                    value={effectiveClaimAmountInr}
                    onChange={(e) => setClaimedAmountInr(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  Clinical Indication / Care Summary for TPA
                </label>
                <textarea
                  rows={2}
                  required
                  minLength={5}
                  value={diagnosisSummary}
                  onChange={(e) => setDiagnosisSummary(e.target.value)}
                  placeholder="e.g. Post-knee replacement domiciliary nursing care with vitals & dressing management"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={
                  submittingClaim ||
                  !activePolicy ||
                  !activeBookingForClaim ||
                  !selectedBookingCovered ||
                  activePolicy.verificationStatus === 'expired'
                }
                className="w-full rounded-xl bg-[#123B63] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap transition-colors"
              >
                {submittingClaim ? 'Submitting Digital Claim to TPA...' : 'Submit Digital Insurance Claim'}
              </button>
            </form>
          )}
        </div>

        {/* Digital Claims History Table */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-teal-700" />
              <h2 className="text-base font-semibold text-slate-900">Digital Claims Tracker</h2>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {claims.length} claims filed
            </span>
          </div>

          {claims.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No digital claims initiated yet. Once you submit a claim for a completed care session, live TPA review status and approved payout amounts appear here.
            </div>
          ) : (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3">Claim & TPA Ref</th>
                    <th className="py-2 pr-3">Session & Policy</th>
                    <th className="py-2 pr-3 text-right">Claimed</th>
                    <th className="py-2 pr-3 text-right">Approved</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {claims.map((clm) => {
                    const booking = bookings.find((b) => b.id === clm.bookingId);
                    const policy = policies.find((p) => p.id === clm.policyId);
                    const inv = clm.invoiceId
                      ? invoices.find((i) => i.id === clm.invoiceId)
                      : null;
                    const statusColor =
                      clm.status === 'settled' || clm.status === 'approved'
                        ? 'text-emerald-700'
                        : clm.status === 'rejected'
                          ? 'text-red-700'
                          : clm.status === 'under_tpa_review'
                            ? 'text-amber-700'
                            : 'text-teal-800';

                    return (
                      <tr key={clm.id}>
                        <td className="py-3 pr-3 align-top">
                          <div className="font-mono font-semibold text-slate-900">{clm.claimCode}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-slate-500">
                            {clm.tpaReference}
                          </div>
                          <div className="mt-1 text-[11px] text-slate-600">
                            {clm.diagnosisOrCareSummary}
                          </div>
                        </td>
                        <td className="py-3 pr-3 align-top">
                          <div className="font-mono font-medium text-slate-800">
                            {booking?.bookingCode || 'Booking'}
                            {inv ? ` · ${inv.invoiceNumber}` : ''}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-600">
                            {policy ? `${policy.insurerName} (${policy.policyCode})` : 'Linked Policy'}
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400">
                            Filed {new Date(clm.submittedAt).toLocaleDateString('en-IN')}
                          </div>
                        </td>
                        <td className="py-3 pr-3 text-right align-top font-mono font-medium tabular-nums text-slate-900">
                          {formatPaise(clm.claimedAmountPaise)}
                        </td>
                        <td className="py-3 pr-3 text-right align-top font-mono font-semibold tabular-nums text-emerald-700">
                          {clm.approvedAmountPaise > 0 ? formatPaise(clm.approvedAmountPaise) : '—'}
                        </td>
                        <td className="py-3 align-top">
                          <div className={`font-mono text-[11px] font-semibold uppercase ${statusColor}`}>
                            {clm.status.replace(/_/g, ' ')}
                          </div>
                          {clm.reviewerNotes && (
                            <div className="mt-1 text-[11px] text-slate-600">{clm.reviewerNotes}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
