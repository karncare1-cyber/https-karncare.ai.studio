import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  BarChart3,
  Check,
  Database,
  Download,
  Eye,
  FileText,
  Headphones,
  Landmark,
  Send,
  Shield,
  UserCog,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  STAFF_AVAILABILITY_LABELS,
  formatPaise,
  type CareCoordinatorMessageRecord,
} from '../types/karncare.ts';
import { maskMobileNumber } from '../utils/phone-mask.ts';
import { DashboardAnalytics } from './DashboardAnalytics.tsx';

type AdminTab = 'analytics' | 'operations' | 'finance' | 'users_providers' | 'audit_scale';

const COMPLAINT_STEPS = [
  'complaint_logged',
  'alert_sent',
  'patient_safety_check',
  'evidence_preserved',
  'staff_response',
  'investigation',
  'decision',
  'appeal_resolution',
];

export const OperationsAdminView: React.FC = () => {
  const {
    workspace,
    marketplace,
    apiFetch,
    refreshWorkspace,
    refreshMarketplace,
    availabilitySyncTick,
    firebaseUser,
    signInWithGoogle,
  } = useAuth();

  const [tab, setTab] = useState<AdminTab>('analytics');
  const [ledgerFilter, setLedgerFilter] = useState<string>('all');
  const [proposedStaffMap, setProposedStaffMap] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Onboard new provider
  const [provName, setProvName] = useState('');
  const [provType, setProvType] = useState('clinic');
  const [provReg, setProvReg] = useState('');
  const [provLocality, setProvLocality] = useState('Indiranagar');

  // Staff credential document verification
  const [reviewNotesMap, setReviewNotesMap] = useState<Record<string, string>>({});
  const [shiftReviewNotesMap, setShiftReviewNotesMap] = useState<Record<string, string>>({});
  const [claimReviewNotesMap, setClaimReviewNotesMap] = useState<Record<string, string>>({});
  const [loadingPreviewId, setLoadingPreviewId] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{
    id: string;
    fileName: string;
    mimeType: string;
    objectUrl: string;
  } | null>(null);
  const [selectedChatCustomerId, setSelectedChatCustomerId] = useState<string>('');
  const [coordinatorReplyDraft, setCoordinatorReplyDraft] = useState('');
  const [sendingCoordinatorReply, setSendingCoordinatorReply] = useState(false);
  const [liveCoordMessages, setLiveCoordMessages] = useState<CareCoordinatorMessageRecord[]>([]);
  const coordWsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (Array.isArray(workspace?.careCoordinatorMessages)) {
      setLiveCoordMessages(workspace.careCoordinatorMessages);
    }
  }, [workspace?.careCoordinatorMessages]);

  useEffect(() => {
    if (firebaseUser && availabilitySyncTick > 0) {
      refreshWorkspace();
    }
  }, [firebaseUser, availabilitySyncTick, refreshWorkspace]);

  useEffect(() => {
    return () => {
      if (previewDoc?.objectUrl) {
        URL.revokeObjectURL(previewDoc.objectUrl);
      }
    };
  }, [previewDoc]);

  if (!firebaseUser) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-16">
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
          <h2 className="text-xl font-semibold text-slate-900">Sign in to access Operations & Super Admin Control</h2>
          <p className="mt-2 text-sm text-slate-600">
            Manage 24-hour duty closures, SOS incidents, due-process complaints, 8 financial ledgers, maker-checker payouts, and immutable audit logs.
          </p>
          <button
            type="button"
            onClick={signInWithGoogle}
            className="mt-5 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-teal-800"
          >
            Sign In with Google
          </button>
        </div>
      </div>
    );
  }

  const currentRole = workspace?.currentUser.role || 'customer';
  const isOpsOrAdmin = ['operations', 'super_admin'].includes(currentRole);

  useEffect(() => {
    if (!firebaseUser || !isOpsOrAdmin) return;
    let cancelled = false;
    const openSocket = async () => {
      try {
        const token = await firebaseUser.getIdToken();
        if (cancelled || !token) return;
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${protocol}//${window.location.host}/ws/care-coordinator`);
        coordWsRef.current = ws;
        ws.onopen = () => {
          ws.send(JSON.stringify({ type: 'auth', token }));
        };
        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(event.data) as {
              type?: string;
              message?: CareCoordinatorMessageRecord;
            };
            if (payload.type === 'chat:message' && payload.message) {
              const incoming = payload.message;
              setLiveCoordMessages((prev) =>
                prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]
              );
            }
          } catch {
            // Ignore malformed socket frames
          }
        };
      } catch {
        // Ignore transient ws startup failure
      }
    };
    openSocket();
    return () => {
      cancelled = true;
      if (coordWsRef.current) {
        coordWsRef.current.close();
        coordWsRef.current = null;
      }
    };
  }, [firebaseUser, isOpsOrAdmin]);

  const coordinatorThreads = useMemo(() => {
    const customerIds = Array.from(
      new Set([
        ...liveCoordMessages.map((m) => m.customerUserId),
        ...(workspace?.users || [])
          .filter((u) => u.role === 'customer')
          .map((u) => u.id),
      ])
    );
    return customerIds.map((cid) => {
      const user = workspace?.users.find((u) => u.id === cid);
      const msgs = liveCoordMessages.filter((m) => m.customerUserId === cid);
      return {
        customerUserId: cid,
        customerName: user?.fullName || `Customer ${cid.slice(0, 6)}`,
        karncareId: user?.karncareId || 'KCC',
        maskedMobile: maskMobileNumber(user?.mobile),
        messages: msgs,
      };
    });
  }, [liveCoordMessages, workspace?.users]);

  const activeThreadId =
    selectedChatCustomerId || coordinatorThreads[0]?.customerUserId || '';
  const activeThread = coordinatorThreads.find(
    (t) => t.customerUserId === activeThreadId
  );

  const handleSendCoordinatorReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = coordinatorReplyDraft.trim();
    if (!cleaned || !activeThreadId || sendingCoordinatorReply) return;
    setSendingCoordinatorReply(true);
    setErr(null);
    try {
      const res = await apiFetch<{ message: CareCoordinatorMessageRecord }>(
        '/api/v1/care-coordinator/messages',
        {
          method: 'POST',
          body: JSON.stringify({
            messageText: cleaned,
            targetCustomerUserId: activeThreadId,
          }),
        }
      );
      setCoordinatorReplyDraft('');
      if (res.message) {
        setLiveCoordMessages((prev) =>
          prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
        );
      }
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Unable to send coordinator reply');
    } finally {
      setSendingCoordinatorReply(false);
    }
  };

  const switchRole = async (newRole: string) => {
    setSubmitting(true);
    setErr(null);
    try {
      await apiFetch('/api/v1/auth/profile', {
        method: 'POST',
        body: JSON.stringify({ role: newRole }),
      });
      await refreshWorkspace();
      setMsg(`Active workspace permission context switched to ${newRole.toUpperCase()}.`);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Role switch failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplacementStep = async (ticketId: string, action: string, proposedStaffId?: string) => {
    setSubmitting(true);
    setErr(null);
    setMsg(null);
    try {
      await apiFetch(`/api/v1/replacements/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify({ action, proposedStaffId }),
      });
      await refreshWorkspace();
      setMsg(
        action === 'ops_close'
          ? '24-Hour Assignment officially closed by Operations and replacement staff activated.'
          : 'Replacement ticket updated.'
      );
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Action failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSosStatus = async (alertId: string, status: string) => {
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/sos/${alertId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          controlRoomNotes: `Control Room updated status to ${status} at ${new Date().toISOString()}`,
        }),
      });
      await refreshWorkspace();
      setMsg(`SOS alert marked as ${status.toUpperCase()}.`);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'SOS update failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleIncidentReportStatus = async (reportId: string, status: string) => {
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/admin/incident-reports/${reportId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      await refreshWorkspace();
      setMsg(`Incident report status updated to ${status.replace(/_/g, ' ').toUpperCase()}.`);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Incident report update failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmergencyDispatchStatus = async (
    dispatchId: string,
    status: 'en_route' | 'arrived' | 'resolved'
  ) => {
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/admin/emergency-dispatches/${dispatchId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          controlRoomNotes: `Control Room marked ${status} at ${new Date().toISOString()}`,
        }),
      });
      await refreshWorkspace();
      setMsg(`Emergency dispatch status updated to ${status.replace(/_/g, ' ').toUpperCase()}.`);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Emergency dispatch update failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleComplaintStep = async (complaintId: string, workflowStep: string, decisionAction?: string) => {
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/complaints/${complaintId}`, {
        method: 'PATCH',
        body: JSON.stringify({ workflowStep, decisionAction }),
      });
      await refreshWorkspace();
      setMsg(`Complaint due-process stage moved to ${workflowStep.replace('_', ' ').toUpperCase()}.`);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Complaint update failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMakerChecker = async (ledgerId: string, decision: 'approved' | 'rejected') => {
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/admin/ledger/${ledgerId}/approve`, {
        method: 'PATCH',
        body: JSON.stringify({ decision }),
      });
      await refreshWorkspace();
      setMsg(`Payout ledger entry ${decision.toUpperCase()} via Maker-Checker.`);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Maker-checker update failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOnboardProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await apiFetch('/api/v1/admin/providers', {
        method: 'POST',
        body: JSON.stringify({
          name: provName,
          providerType: provType,
          registrationNumber: provReg,
          locality: provLocality,
          basePricePaise: 120000,
        }),
      });
      setProvName('');
      setProvReg('');
      await Promise.all([refreshMarketplace(), refreshWorkspace()]);
      setMsg('New verified partner onboarded to marketplace.');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Onboarding failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleUserStatus = async (userId: string, isActive: boolean) => {
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/admin/users/${userId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          isActive: !isActive,
          verificationStatus: !isActive ? 'verified' : 'suspended',
        }),
      });
      await refreshWorkspace();
      setMsg(`Account ${!isActive ? 'reactivated' : 'suspended'} with audit log entry.`);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Status update failed');
    } finally {
      setSubmitting(false);
    }
  };

  const closePreviewModal = () => {
    if (previewDoc?.objectUrl) {
      URL.revokeObjectURL(previewDoc.objectUrl);
    }
    setPreviewDoc(null);
  };

  const handleInspectStaffDoc = async (docId: string, fileName: string, mimeType: string) => {
    if (!firebaseUser) return;
    setLoadingPreviewId(docId);
    setErr(null);
    try {
      const token = await firebaseUser.getIdToken();
      const res = await fetch(`/api/v1/admin/staff-documents/${docId}/file`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.error || `Failed to load document (${res.status})`);
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      if (previewDoc?.objectUrl) {
        URL.revokeObjectURL(previewDoc.objectUrl);
      }
      setPreviewDoc({ id: docId, fileName, mimeType, objectUrl });
      await refreshWorkspace();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Unable to inspect document');
    } finally {
      setLoadingPreviewId(null);
    }
  };

  const handleVerifyStaffDoc = async (docId: string, decision: 'approved' | 'rejected') => {
    const notes = (reviewNotesMap[docId] || '').trim();
    if (decision === 'rejected' && !notes) {
      setErr('Please enter verification / rejection remarks before rejecting a staff document.');
      return;
    }
    setSubmitting(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/v1/admin/staff-documents/${docId}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({
          decision,
          reviewNotes: notes,
        }),
      });
      await Promise.all([refreshWorkspace(), refreshMarketplace()]);
      const nextStatus = res?.compliance?.recommendedProfileStatus || (decision === 'approved' ? 'pending_review' : 'rejected');
      setMsg(
        `Staff document ${decision.toUpperCase()}. Staff profile verification status is now ${String(nextStatus).replace(/_/g, ' ').toUpperCase()}.`
      );
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Document verification update failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAdminToggleStaffAvailability = async (
    staffId: string,
    availabilityStatus: 'on_duty' | 'off_duty'
  ) => {
    setSubmitting(true);
    setErr(null);
    try {
      const res = await apiFetch('/api/v1/staff/availability', {
        method: 'PATCH',
        body: JSON.stringify({ staffId, availabilityStatus }),
      });
      await Promise.all([refreshMarketplace(), refreshWorkspace()]);
      setMsg(
        `${res.staff.fullName} (${res.staff.staffCode}) updated to ${STAFF_AVAILABILITY_LABELS[res.staff.availabilityStatus] || availabilityStatus}.`
      );
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Unable to update staff availability');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewShiftRequest = async (
    requestId: string,
    decision: 'approved' | 'rejected'
  ) => {
    const notes = (shiftReviewNotesMap[requestId] || '').trim();
    if (decision === 'rejected' && !notes) {
      setErr('Please enter review remarks before rejecting a shift or day-off request.');
      return;
    }
    setSubmitting(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/v1/admin/shift-requests/${requestId}`, {
        method: 'PATCH',
        body: JSON.stringify({ decision, reviewNotes: notes }),
      });
      await refreshWorkspace();
      setMsg(
        `Shift request ${res.shiftRequest.requestCode} ${decision.toUpperCase()}.`
      );
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Unable to review shift request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewInsuranceClaim = async (
    claimId: string,
    status: 'under_tpa_review' | 'approved' | 'settled' | 'rejected'
  ) => {
    const notes = (claimReviewNotesMap[claimId] || '').trim();
    if (status === 'rejected' && !notes) {
      setErr('Please enter reviewer remarks before rejecting an insurance claim.');
      return;
    }
    setSubmitting(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/v1/admin/insurance-claims/${claimId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewerNotes: notes }),
      });
      await refreshWorkspace();
      setMsg(
        `Insurance claim ${res.claim.claimCode} updated to ${status.replace(/_/g, ' ').toUpperCase()}.`
      );
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Unable to update insurance claim');
    } finally {
      setSubmitting(false);
    }
  };

  const onDutyStaffCount = marketplace.staff.filter((s) => s.availabilityStatus === 'on_duty').length;
  const availableStaffCount = marketplace.staff.filter((s) => s.availabilityStatus === 'available').length;
  const offDutyStaffCount = marketplace.staff.filter((s) => s.availabilityStatus === 'off_duty').length;

  const totalRevenuePaise =
    workspace?.ledgerEntries
      .filter((l) => l.ledgerType === 'platform_revenue')
      .reduce((a, b) => a + b.amountPaise, 0) ?? 0;

  const filteredLedgers = (workspace?.ledgerEntries || []).filter(
    (l) => ledgerFilter === 'all' || l.ledgerType === ledgerFilter
  );

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      {/* Header + Role Context Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#123B63]/15 pb-4">
        <div>
          <div className="text-xs font-semibold text-[#0F766E]">
            Karncare Operations & Super Admin Control · Active Role: <span className="font-mono">{currentRole.toUpperCase()}</span>
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-[#123B63]">Control Room, Finance Ledgers & Governance</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Test RBAC Role:</span>
          {(['customer', 'staff', 'operations', 'super_admin'] as const).map((r) => (
            <button
              key={r}
              type="button"
              disabled={submitting}
              onClick={() => switchRole(r)}
              className={`min-h-[38px] rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                currentRole === r
                  ? 'border-[#159B91] bg-[#159B91] text-white shadow-sm'
                  : 'border-[#123B63]/20 bg-white text-[#123B63] hover:border-[#159B91] hover:bg-[#F7F9FB]'
              }`}
            >
              {r.replace('_', ' ').toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {!isOpsOrAdmin && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Your current account role is <strong>{currentRole.toUpperCase()}</strong>. Switch to{' '}
          <strong>OPERATIONS</strong> or <strong>SUPER ADMIN</strong> above to authorize 24-hour duty closures or maker-checker payouts.
        </div>
      )}

      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{msg}</div>}
      {err && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{err}</div>}

      {/* Top KPI Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Registered Users</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {workspace?.users.length ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">On-Duty / Staffing</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-teal-700">
            {onDutyStaffCount}{' '}
            <span className="text-sm font-normal text-slate-500">/ {marketplace.staff.length}</span>
          </div>
          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
            {availableStaffCount} ready · {offDutyStaffCount} off-duty
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Partner Providers</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {marketplace.providers.length}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Active Bookings</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {workspace?.bookings.length ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Active SOS Alerts</div>
          <div className="mt-1 font-mono text-2xl font-bold tabular-nums text-red-700">
            {workspace?.emergencyAlerts.filter((a) => a.status === 'active').length ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Platform Revenue</div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-teal-700">
            {formatPaise(totalRevenuePaise)}
          </div>
        </div>
      </div>

      {/* Admin Sub-Navigation */}
      <div
        role="tablist"
        aria-label="Operations and Admin Sections"
        className="flex max-w-full items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-[#123B63]/15 bg-[#F7F9FB] p-1 w-full lg:w-fit"
      >
        {(
          [
            { id: 'analytics', label: 'Dashboard Analytics', icon: BarChart3 },
            { id: 'operations', label: 'Operations Control Room', icon: Activity },
            { id: 'finance', label: '8 Financial Ledgers & Maker-Checker', icon: Landmark },
            { id: 'users_providers', label: 'Users, Staff & Provider Onboarding', icon: UserCog },
            { id: 'audit_scale', label: 'Audit Logs & 1 Cr Architecture', icon: Database },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#123B63] text-white shadow-sm'
                  : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#159B91]' : ''}`} />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 0: DASHBOARD ANALYTICS (RECHARTS) */}
      {tab === 'analytics' && (
        <DashboardAnalytics
          workspace={workspace}
          marketplace={marketplace}
          isOpsOrAdmin={isOpsOrAdmin}
          apiFetch={apiFetch}
        />
      )}

      {/* TAB 1: OPERATIONS CONTROL ROOM */}
      {tab === 'operations' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* 24-Hour Replacement Ticket Pipeline (Sole Ops Closure Authority) */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
              <h2 className="text-lg font-semibold text-slate-900">
                24-Hour Duty Replacement & Official Operations Closure
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                Only authorised Karncare Operations personnel can officially close a 24-hour assignment after customer approval and handover completion.
              </p>

              <div className="mt-4 divide-y divide-slate-100">
                {(workspace?.replacementRequests || []).map((rep) => (
                  <div key={rep.id} className="py-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-slate-900">{rep.ticketCode}</span>
                      <span className="font-medium text-amber-700">{rep.status.replace('_', ' ').toUpperCase()}</span>
                    </div>
                    <p className="mt-1 text-slate-600">{rep.reason}</p>
                    <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500">
                      <span>Proposed Staff: {rep.proposedStaffId ? 'Assigned' : 'Pending'}</span>
                      <span>Customer Approved: {rep.customerApproved ? 'Yes' : 'No'}</span>
                      <span>Handover Confirmed: {rep.handoverCompleted ? 'Yes' : 'No'}</span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {!rep.proposedStaffId && (
                        <>
                          <select
                            value={proposedStaffMap[rep.id] || marketplace.staff[2]?.id || ''}
                            onChange={(e) =>
                              setProposedStaffMap((prev) => ({ ...prev, [rep.id]: e.target.value }))
                            }
                            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                          >
                            {marketplace.staff.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.fullName} ({st.staffCode} · {st.category})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              handleReplacementStep(
                                rep.id,
                                'propose_staff',
                                proposedStaffMap[rep.id] || marketplace.staff[2]?.id
                              )
                            }
                            className="rounded-xl bg-[#123B63] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0f3152] transition-colors"
                          >
                            Propose Replacement
                          </button>
                        </>
                      )}

                      {rep.status !== 'closed' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleReplacementStep(rep.id, 'ops_close')}
                          className="rounded-xl bg-[#159B91] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0F766E] transition-colors"
                        >
                          Ops Official Close 24h Duty & Activate Relief
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Emergency SOS Incident Command */}
            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
              <div className="flex items-center gap-2 text-red-700">
                <AlertOctagon className="h-4 w-4" />
                <h2 className="text-lg font-semibold text-slate-900">SOS Incident Command</h2>
              </div>
              <div className="mt-4 divide-y divide-slate-100 text-xs">
                {(workspace?.emergencyAlerts || []).map((al) => (
                  <div key={al.id} className="py-3">
                    <div className="flex justify-between font-semibold text-slate-900">
                      <span className="font-mono">{al.alertCode}</span>
                      <span className={al.status === 'active' ? 'text-red-700' : 'text-emerald-700'}>
                        {al.status.toUpperCase()}
                      </span>
                    </div>
                    <div className="mt-1 text-slate-600">
                      Type: {al.emergencyType.replace('_', ' ').toUpperCase()} · GPS ({al.lat.toFixed(4)}, {al.lng.toFixed(4)})
                    </div>
                    <p className="mt-1 text-slate-500">{al.notes}</p>
                    {al.status !== 'resolved' && (
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleSosStatus(al.id, 'acknowledged')}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-800"
                        >
                          Acknowledge
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSosStatus(al.id, 'resolved')}
                          className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white"
                        >
                          Mark Resolved
                        </button>
                      </div>
                    )}
                  </div>
                ))}
                {(workspace?.emergencyAlerts || []).length === 0 && (
                  <p className="py-6 text-slate-500">No active Staff SOS alerts.</p>
                )}
              </div>

              {(workspace?.incidentReports || []).length > 0 && (
                <div className="mt-5 border-t border-slate-200 pt-4">
                  <div className="text-xs font-semibold text-slate-900">
                    Detailed SOS Incident Reports ({workspace?.incidentReports.length})
                  </div>
                  <div className="mt-2 divide-y divide-slate-100 text-xs">
                    {(workspace?.incidentReports || []).map((rep) => (
                      <div key={rep.id} className="py-3">
                        <div className="flex justify-between font-semibold text-slate-900">
                          <span className="font-mono">{rep.reportCode} · {rep.severity.toUpperCase()}</span>
                          <span className="text-teal-700">{rep.status.replace(/_/g, ' ').toUpperCase()}</span>
                        </div>
                        <div className="mt-0.5 text-slate-600">
                          {rep.incidentType.replace(/_/g, ' ').toUpperCase()} · GPS ({rep.lat.toFixed(4)}, {rep.lng.toFixed(4)}) ·{' '}
                          {new Date(rep.incidentTime).toLocaleString()}
                        </div>
                        <p className="mt-1 text-slate-700">{rep.description}</p>
                        {rep.status !== 'resolved' && (
                          <div className="mt-2 flex gap-2">
                            <button
                              type="button"
                              disabled={!isOpsOrAdmin || submitting}
                              onClick={() => handleIncidentReportStatus(rep.id, 'under_review')}
                              className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-800 disabled:opacity-50"
                            >
                              Under Review
                            </button>
                            <button
                              type="button"
                              disabled={!isOpsOrAdmin || submitting}
                              onClick={() => handleIncidentReportStatus(rep.id, 'resolved')}
                              className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                            >
                              Resolve Report
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(workspace?.emergencyDispatches || []).length > 0 && (
                <div className="mt-5 border-t border-slate-200 pt-4">
                  <div className="text-xs font-semibold text-slate-900">
                    Ambulance & Geo-Located SOS Dispatches ({workspace?.emergencyDispatches.length})
                  </div>
                  <div className="mt-2 divide-y divide-slate-100 text-xs">
                    {(workspace?.emergencyDispatches || []).map((disp) => (
                      <div key={disp.id} className="py-3">
                        <div className="flex justify-between font-semibold text-slate-900">
                          <span className="font-mono tabular-nums">
                            {disp.dispatchCode} · {disp.dispatchMode === 'ambulance_dispatch' ? 'AMBULANCE' : 'RESPONDERS'}
                          </span>
                          <span className={disp.status === 'resolved' ? 'text-emerald-700' : 'text-red-700'}>
                            {disp.status.replace(/_/g, ' ').toUpperCase()}
                          </span>
                        </div>
                        <div className="mt-0.5 text-slate-600 tabular-nums">
                          {disp.serviceArea} · GPS ({disp.lat.toFixed(4)}, {disp.lng.toFixed(4)}) ·{' '}
                          {disp.assignedProviderName || '108 Dispatch'}
                        </div>
                        {disp.notes && <p className="mt-1 text-slate-700">{disp.notes}</p>}
                        {disp.status !== 'resolved' && disp.status !== 'cancelled' && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={!isOpsOrAdmin || submitting}
                              onClick={() => handleEmergencyDispatchStatus(disp.id, 'en_route')}
                              className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-800 disabled:opacity-50"
                            >
                              En Route
                            </button>
                            <button
                              type="button"
                              disabled={!isOpsOrAdmin || submitting}
                              onClick={() => handleEmergencyDispatchStatus(disp.id, 'arrived')}
                              className="rounded border border-slate-300 px-2.5 py-1 text-[11px] font-medium text-slate-800 disabled:opacity-50"
                            >
                              Arrived
                            </button>
                            <button
                              type="button"
                              disabled={!isOpsOrAdmin || submitting}
                              onClick={() => handleEmergencyDispatchStatus(disp.id, 'resolved')}
                              className="rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                            >
                              Resolve
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Live Staff On-Duty / Off-Duty Availability Roster */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Live Staff Availability Roster
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Real-time staffing levels synced immediately from the Staff Duty App to Operations and Marketplace.
                </p>
              </div>
              <div className="font-mono text-xs tabular-nums text-slate-700">
                On-Duty: {onDutyStaffCount} · Available: {availableStaffCount} · Off-Duty: {offDutyStaffCount}
              </div>
            </div>
            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {marketplace.staff.map((st) => {
                const statusLabel =
                  STAFF_AVAILABILITY_LABELS[st.availabilityStatus] || st.availabilityStatus;
                const statusColor =
                  st.availabilityStatus === 'on_duty'
                    ? 'text-teal-700'
                    : st.availabilityStatus === 'available'
                      ? 'text-emerald-700'
                      : st.availabilityStatus === 'off_duty'
                        ? 'text-slate-500'
                        : 'text-amber-700';
                return (
                  <div key={st.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {st.fullName} · <span className="font-mono text-slate-600">{st.staffCode}</span>
                      </div>
                      <div className="text-slate-500">
                        {st.qualification} · {st.serviceArea}, {st.city}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className={`font-mono font-semibold uppercase ${statusColor}`}>
                        {statusLabel}
                      </span>
                      <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                        <button
                          type="button"
                          disabled={!isOpsOrAdmin || submitting || st.availabilityStatus === 'on_duty'}
                          onClick={() => handleAdminToggleStaffAvailability(st.id, 'on_duty')}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50 ${
                            st.availabilityStatus === 'on_duty'
                              ? 'bg-[#159B91] text-white'
                              : 'text-[#123B63] hover:bg-white'
                          }`}
                        >
                          On-Duty
                        </button>
                        <button
                          type="button"
                          disabled={!isOpsOrAdmin || submitting || st.availabilityStatus === 'off_duty'}
                          onClick={() => handleAdminToggleStaffAvailability(st.id, 'off_duty')}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 disabled:opacity-50 ${
                            st.availabilityStatus === 'off_duty'
                              ? 'bg-[#123B63] text-white'
                              : 'text-[#123B63] hover:bg-white'
                          }`}
                        >
                          Off-Duty
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Staff Shift Slot & Day-Off Admin Approval Queue */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Staff Shift Slot & Day-Off Approval Queue
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Review and approve or reject schedule slot and leave requests submitted from the Staff Shift Calendar.
                </p>
              </div>
              <div className="font-mono text-xs tabular-nums text-slate-700">
                Pending:{' '}
                {(workspace?.staffShiftRequests || []).filter((r) => r.status === 'pending_approval').length}
                {' · '}Total: {(workspace?.staffShiftRequests || []).length}
              </div>
            </div>

            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {(workspace?.staffShiftRequests || []).length === 0 ? (
                <p className="py-6 text-slate-500">
                  No staff shift slot or day-off requests in queue yet.
                </p>
              ) : (
                (workspace?.staffShiftRequests || []).map((req) => {
                  const staffMember = marketplace.staff.find((s) => s.id === req.staffId);
                  const statusColor =
                    req.status === 'approved'
                      ? 'text-emerald-700'
                      : req.status === 'rejected'
                        ? 'text-red-700'
                        : req.status === 'cancelled'
                          ? 'text-slate-400'
                          : 'text-amber-700';

                  return (
                    <div key={req.id} className="py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="font-semibold text-slate-900">
                            <span className="font-mono">{req.requestCode}</span> ·{' '}
                            {staffMember ? `${staffMember.fullName} (${staffMember.staffCode})` : req.staffId}
                          </div>
                          <div className="mt-0.5 text-slate-600">
                            {req.requestType === 'day_off'
                              ? 'DAY OFF REQUEST'
                              : `SHIFT SLOT: ${req.shiftSlot.replace(/_/g, ' ').toUpperCase()}`}{' '}
                            ·{' '}
                            <span className="font-mono tabular-nums text-teal-800">
                              {req.requestDate} ({req.startTime}–{req.endTime})
                            </span>
                          </div>
                          {req.reason && <p className="mt-1 text-slate-600">{req.reason}</p>}
                          {req.reviewNotes && (
                            <p className="mt-1 text-[11px] text-slate-700">
                              <strong>Review Remarks:</strong> {req.reviewNotes}
                            </p>
                          )}
                        </div>
                        <span className={`font-mono font-semibold uppercase ${statusColor}`}>
                          {req.status.replace(/_/g, ' ')}
                        </span>
                      </div>

                      {req.status === 'pending_approval' && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            placeholder="Approval or rejection remarks (required for rejection)..."
                            value={shiftReviewNotesMap[req.id] ?? ''}
                            onChange={(e) =>
                              setShiftReviewNotesMap((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            disabled={!isOpsOrAdmin || submitting}
                            className="min-w-64 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={!isOpsOrAdmin || submitting}
                            onClick={() => handleReviewShiftRequest(req.id, 'approved')}
                            className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            Approve Request
                          </button>
                          <button
                            type="button"
                            disabled={!isOpsOrAdmin || submitting}
                            onClick={() => handleReviewShiftRequest(req.id, 'rejected')}
                            className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Health Insurance & TPA Digital Claims Verification Queue */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Health Insurance & TPA Digital Claims Queue
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  Verify completed care GST invoices against customer health policies and settle approved claims.
                </p>
              </div>
              <div className="font-mono text-xs tabular-nums text-slate-700">
                Open:{' '}
                {(workspace?.insuranceClaims || []).filter((c) =>
                  ['submitted', 'under_tpa_review'].includes(c.status)
                ).length}
                {' · '}Total: {(workspace?.insuranceClaims || []).length}
              </div>
            </div>

            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {(workspace?.insuranceClaims || []).length === 0 ? (
                <p className="py-6 text-slate-500">
                  No digital insurance claims submitted yet. Customers can initiate claims from the Insurance & Claims tab.
                </p>
              ) : (
                (workspace?.insuranceClaims || []).map((clm) => {
                  const policy = (workspace?.insurancePolicies || []).find((p) => p.id === clm.policyId);
                  const booking = (workspace?.bookings || []).find((b) => b.id === clm.bookingId);
                  return (
                    <div key={clm.id} className="py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="font-mono font-semibold text-slate-900">
                            {clm.claimCode} · {clm.tpaReference} · {booking?.bookingCode || 'Completed Booking'}
                          </div>
                          <div className="mt-0.5 text-slate-700">
                            {policy ? `${policy.insurerName} (${policy.policyCode})` : 'Linked Policy'} ·{' '}
                            {clm.claimType.replace(/_/g, ' ').toUpperCase()}
                          </div>
                          <p className="mt-1 text-slate-600">{clm.diagnosisOrCareSummary}</p>
                        </div>
                        <div className="text-right">
                          <div className="font-mono font-semibold tabular-nums text-slate-900">
                            Claimed {formatPaise(clm.claimedAmountPaise)}
                          </div>
                          <div className="font-mono text-[11px] font-semibold uppercase text-teal-800">
                            {clm.status.replace(/_/g, ' ')}
                            {clm.approvedAmountPaise > 0
                              ? ` · Approved ${formatPaise(clm.approvedAmountPaise)}`
                              : ''}
                          </div>
                        </div>
                      </div>

                      {!['settled', 'rejected'].includes(clm.status) && (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            placeholder="TPA remarks / settlement note (required for rejection)..."
                            value={claimReviewNotesMap[clm.id] ?? clm.reviewerNotes ?? ''}
                            onChange={(e) =>
                              setClaimReviewNotesMap((prev) => ({ ...prev, [clm.id]: e.target.value }))
                            }
                            disabled={!isOpsOrAdmin || submitting}
                            className="min-w-64 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                          />
                          {clm.status === 'submitted' && (
                            <button
                              type="button"
                              disabled={!isOpsOrAdmin || submitting}
                              onClick={() => handleReviewInsuranceClaim(clm.id, 'under_tpa_review')}
                              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              Mark TPA Review
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={!isOpsOrAdmin || submitting}
                            onClick={() => handleReviewInsuranceClaim(clm.id, 'settled')}
                            className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            Approve & Settle
                          </button>
                          <button
                            type="button"
                            disabled={!isOpsOrAdmin || submitting}
                            onClick={() => handleReviewInsuranceClaim(clm.id, 'rejected')}
                            className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            Reject
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Due-Process Complaint Investigation */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h2 className="text-lg font-semibold text-slate-900">
              Strict Due-Process Complaint & Violation Investigation
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Workflow: Complaint → Alert → Patient Safety Check → Evidence Preservation → Staff Response → Investigation → Decision → Appeal/Resolution.
            </p>
            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {(workspace?.complaints || []).map((c) => (
                <div key={c.id} className="py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-slate-900">
                      {c.complaintCode} · {c.category} ({c.severity.toUpperCase()})
                    </span>
                    <span className="font-medium text-teal-700">
                      Current Stage: {c.workflowStep.replace('_', ' ').toUpperCase()} · Decision: {c.decisionAction.toUpperCase()}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-600">{c.description}</p>
                  {c.staffResponse && (
                    <div className="mt-1 text-slate-700">
                      <strong>Staff Response:</strong> {c.staffResponse}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <select
                      value={c.workflowStep}
                      onChange={(e) => handleComplaintStep(c.id, e.target.value, c.decisionAction)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      {COMPLAINT_STEPS.map((st) => (
                        <option key={st} value={st}>
                          {st.replace('_', ' ').toUpperCase()}
                        </option>
                      ))}
                    </select>
                    <select
                      value={c.decisionAction}
                      onChange={(e) => handleComplaintStep(c.id, 'decision', e.target.value)}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                    >
                      <option value="pending">Decision: Pending Investigation</option>
                      <option value="warning">Warning</option>
                      <option value="retraining">Mandatory Retraining</option>
                      <option value="temp_restriction">Temporary Booking Restriction</option>
                      <option value="suspension">Suspension During Investigation</option>
                      <option value="termination">Contract Termination</option>
                      <option value="lawful_recovery">Lawful Loss Recovery</option>
                      <option value="police_referral">Police Complaint Referral</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Live Care Coordinator Desk (WebSocket Real-Time Customer Q&A) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#123B63] text-[#D9B66F]">
                  <Headphones className="h-4.5 w-4.5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-bold text-[#123B63]">
                    Live Care Coordinator Desk (Real-Time WebSocket)
                  </h2>
                  <p className="text-xs text-slate-600">
                    Answer active care-plan questions from Customer & Family Portal users in real time.
                  </p>
                </div>
              </div>
              <select
                aria-label="Select customer care thread"
                value={activeThreadId}
                onChange={(e) => setSelectedChatCustomerId(e.target.value)}
                className="rounded-xl border border-slate-300 bg-[#F7F9FB] px-3 py-2 text-xs font-medium text-[#123B63]"
              >
                {coordinatorThreads.map((th) => (
                  <option key={th.customerUserId} value={th.customerUserId}>
                    {th.customerName} ({th.karncareId} · {th.maskedMobile}) · {th.messages.length} msgs
                  </option>
                ))}
              </select>
            </div>

            <div className="mt-4 max-h-64 space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 bg-[#F7F9FB] p-4 text-xs">
              {(activeThread?.messages || []).map((m) => {
                const isCust = m.senderRole === 'customer';
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isCust ? 'items-start' : 'items-end'}`}
                  >
                    <div className="mb-0.5 text-[10px] font-semibold text-slate-500">
                      {m.senderName} ·{' '}
                      {new Date(m.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </div>
                    <div
                      className={`max-w-[80%] rounded-xl px-3 py-2 ${
                        isCust
                          ? 'border border-slate-200 bg-white text-slate-800'
                          : 'bg-[#123B63] text-white'
                      }`}
                    >
                      {m.messageText}
                    </div>
                  </div>
                );
              })}
              {(activeThread?.messages || []).length === 0 && (
                <p className="py-4 text-center text-slate-500">
                  No messages in this customer care thread yet.
                </p>
              )}
            </div>

            <form onSubmit={handleSendCoordinatorReply} className="mt-3 flex gap-2">
              <input
                type="text"
                disabled={!isOpsOrAdmin || !activeThreadId || sendingCoordinatorReply}
                value={coordinatorReplyDraft}
                onChange={(e) => setCoordinatorReplyDraft(e.target.value)}
                placeholder="Reply as Care Coordinator (pushes instantly to customer widget)..."
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs focus:border-[#159B91] focus:outline-none disabled:bg-slate-50"
              />
              <button
                type="submit"
                disabled={!isOpsOrAdmin || !activeThreadId || !coordinatorReplyDraft.trim() || sendingCoordinatorReply}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#159B91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:opacity-50 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                Send Reply
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB 2: 8 SEPARATE FINANCIAL LEDGERS + MAKER-CHECKER */}
      {tab === 'finance' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">8-Ledger Finance Engine & Maker-Checker Payouts</h2>
              <p className="text-xs text-slate-600">
                Customer service credits, staff wages, vendor commissions, and platform revenue are strictly segregated.
              </p>
            </div>
            <select
              value={ledgerFilter}
              onChange={(e) => setLedgerFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="all">All 8 Ledgers</option>
              <option value="customer_payment">Customer Payment Ledger</option>
              <option value="customer_service_credit">Customer Service Credit Ledger</option>
              <option value="staff_earnings">Staff Earnings Ledger</option>
              <option value="provider_settlement">Provider Settlement Ledger</option>
              <option value="vendor_commission">Vendor Commission Ledger</option>
              <option value="platform_revenue">Platform Revenue Ledger</option>
              <option value="refund">Refund Ledger</option>
              <option value="referral_reward">Referral Reward Ledger</option>
            </select>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Ledger</th>
                  <th className="py-2 pr-3">Account ID</th>
                  <th className="py-2 pr-3">Description</th>
                  <th className="py-2 pr-3">Maker-Checker</th>
                  <th className="py-2 pr-3 text-right">Amount</th>
                  <th className="py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLedgers.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">
                      {l.ledgerType.replace('_', ' ').toUpperCase()}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-700">{l.accountId}</td>
                    <td className="py-2.5 pr-3 text-slate-600">{l.description}</td>
                    <td className="py-2.5 pr-3 font-mono text-slate-700">{l.makerCheckerStatus.toUpperCase()}</td>
                    <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums text-slate-900">
                      {l.direction === 'debit' ? '-' : '+'}
                      {formatPaise(l.amountPaise)}
                    </td>
                    <td className="py-2.5 text-right">
                      {l.makerCheckerStatus === 'pending_checker' && (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleMakerChecker(l.id, 'approved')}
                          className="inline-flex items-center gap-1 rounded bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-800"
                        >
                          <Check className="h-3 w-3" /> Checker Approve
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Referral Rewards & Anti-Fraud Governance */}
          <div className="mt-8 border-t border-slate-200 pt-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Referral Engine Rewards & Anti-Fraud Oversight
                </h3>
                <p className="text-xs text-slate-600">
                  Automated booking-completion reward approvals (zero financial kickbacks for doctor attributions).
                </p>
              </div>
              <div className="font-mono text-xs tabular-nums text-slate-700">
                Rewards Credited: {(workspace?.referralRewards || []).length} · Total:{' '}
                {formatPaise(
                  (workspace?.referralRewards || []).reduce((acc, r) => acc + r.grossRewardPaise, 0)
                )}
              </div>
            </div>
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {(workspace?.referralRewards || []).map((rw) => (
                <div key={rw.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div>
                    <div className="font-mono font-semibold text-slate-900">
                      {rw.rewardCode} · {rw.referralType.replace(/_/g, ' ').toUpperCase()}
                    </div>
                    <div className="text-slate-600">{rw.eligibilityReason}</div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono font-semibold tabular-nums text-emerald-700">
                      +{formatPaise(rw.grossRewardPaise)}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{rw.status.toUpperCase()}</div>
                  </div>
                </div>
              ))}
              {(workspace?.referralRewards || []).length === 0 && (
                <p className="py-4 text-slate-500">No referral rewards issued yet.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: USERS, STAFF & PROVIDER ONBOARDING */}
      {tab === 'users_providers' && (
        <div className="space-y-6">
          {/* Staff Credential & Document Verification Queue */}
          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Staff Credential & Document Verification Queue
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Private staff KYC, Nursing Council registration, and bank documents stored in Firebase Cloud Storage. Inspect files securely and approve or reject verification.
                </p>
              </div>
              <div className="font-mono text-xs tabular-nums text-slate-600">
                Pending:{' '}
                {(workspace?.staffDocuments || []).filter((d) => d.verificationStatus === 'pending_admin_review').length}
                {' · '}Total: {(workspace?.staffDocuments || []).length}
              </div>
            </div>

            {/* Per-Staff Mandatory Identity & Qualification Compliance Overview */}
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {marketplace.staff.map((st) => {
                const stDocs = [...(workspace?.staffDocuments || [])]
                  .filter((d) => d.staffId === st.id)
                  .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
                const latestByType = new Map<string, string>();
                for (const doc of stDocs) {
                  if (!latestByType.has(doc.documentType)) {
                    latestByType.set(doc.documentType, doc.verificationStatus);
                  }
                }
                const isClinical = ['anm', 'gnm', 'bsc_nursing', 'registered_nurse'].includes(st.category);
                const requiredTypes = isClinical
                  ? ['identity_kyc', 'nursing_registration', 'qualification_certificate']
                  : ['identity_kyc', 'qualification_certificate'];
                const approvedCount = requiredTypes.filter((rt) => latestByType.get(rt) === 'approved').length;
                const pendingCount = stDocs.filter((d) => d.verificationStatus === 'pending_admin_review').length;
                const requiredCount = requiredTypes.length;
                return (
                  <div key={st.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px]">
                    <div className="font-semibold text-slate-900 truncate">{st.fullName}</div>
                    <div className="font-mono text-slate-500">
                      {st.staffCode} · {st.category.replace(/_/g, ' ').toUpperCase()} ·{' '}
                      <span className="text-slate-700">
                        {(STAFF_AVAILABILITY_LABELS[st.availabilityStatus] || st.availabilityStatus).toUpperCase()}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between">
                      <span
                        className={`font-mono font-semibold ${
                          st.verificationStatus === 'verified'
                            ? 'text-emerald-700'
                            : st.verificationStatus === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                        }`}
                      >
                        {st.verificationStatus.replace(/_/g, ' ').toUpperCase()}
                      </span>
                      <span className="font-mono tabular-nums text-slate-600">
                        {approvedCount}/{requiredCount} req {pendingCount > 0 ? `(${pendingCount} pend)` : ''}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-4 divide-y divide-slate-100 text-xs">
              {(workspace?.staffDocuments || []).length === 0 ? (
                <div className="py-6 text-center text-slate-500">
                  No staff credential documents awaiting review. Staff can upload documents from the Staff Duty Console.
                </div>
              ) : (
                (workspace?.staffDocuments || []).map((doc) => {
                  const staffMember = marketplace.staff.find((s) => s.id === doc.staffId);
                  return (
                    <div key={doc.id} className="py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2 font-semibold text-slate-900">
                            <FileText className="h-4 w-4 text-teal-700" />
                            <span>
                              {staffMember ? `${staffMember.fullName} (${staffMember.staffCode})` : doc.staffId}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="text-teal-800">{doc.documentType.replace(/_/g, ' ').toUpperCase()}</span>
                          </div>
                          <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                            {doc.originalFileName} · {Math.max(1, Math.round(doc.fileSizeBytes / 1024))} KB · SHA-256{' '}
                            {doc.sha256Checksum.slice(0, 12)}… · Uploaded {new Date(doc.createdAt).toLocaleString()}
                          </div>
                          {doc.reviewNotes && (
                            <div className="mt-1 text-[11px] text-slate-700">
                              <strong>Review Notes:</strong> {doc.reviewNotes}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <span
                            className={`font-semibold ${
                              doc.verificationStatus === 'approved'
                                ? 'text-emerald-700'
                                : doc.verificationStatus === 'rejected'
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {doc.verificationStatus.replace(/_/g, ' ').toUpperCase()}
                          </span>
                          <button
                            type="button"
                            disabled={!isOpsOrAdmin || loadingPreviewId === doc.id}
                            onClick={() => handleInspectStaffDoc(doc.id, doc.originalFileName, doc.mimeType)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Eye className="h-3.5 w-3.5 text-teal-700" />
                            {loadingPreviewId === doc.id ? 'Loading...' : 'Inspect File'}
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          placeholder="Verification / rejection remarks for staff & audit log..."
                          value={reviewNotesMap[doc.id] ?? doc.reviewNotes ?? ''}
                          onChange={(e) =>
                            setReviewNotesMap((prev) => ({ ...prev, [doc.id]: e.target.value }))
                          }
                          disabled={!isOpsOrAdmin || submitting}
                          className="min-w-64 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          disabled={!isOpsOrAdmin || submitting}
                          onClick={() => handleVerifyStaffDoc(doc.id, 'approved')}
                          className="rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Approve Credential
                        </button>
                        <button
                          type="button"
                          disabled={!isOpsOrAdmin || submitting}
                          onClick={() => handleVerifyStaffDoc(doc.id, 'rejected')}
                          className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-slate-900">
                  User & Account Verification / Suspension
                </h2>
                <span className="text-[11px] text-slate-500">
                  Middle 4 digits masked (XXXX)
                </span>
              </div>
              <div className="mt-4 divide-y divide-slate-100 text-xs">
                {(workspace?.users || []).map((u) => (
                  <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <div className="font-semibold text-slate-900">
                        {u.fullName} · <span className="font-mono text-teal-700">{u.karncareId}</span>
                      </div>
                      <div className="text-slate-500">
                        {u.email} · Mobile:{' '}
                        <span className="font-mono text-slate-800">
                          {maskMobileNumber(u.mobile) || 'Not provided'}
                        </span>{' '}
                        · Role: {u.role.toUpperCase()} · Status: {u.verificationStatus.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleToggleUserStatus(u.id, u.isActive)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                          u.isActive
                            ? 'border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
                            : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        }`}
                      >
                        {u.isActive ? 'Suspend Account' : 'Reactivate'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
              <h2 className="text-lg font-semibold text-slate-900">Onboard New Verified Partner</h2>
              <form onSubmit={handleOnboardProvider} className="mt-4 space-y-3">
                <input
                  type="text"
                  required
                  placeholder="Partner Organisation / Doctor Name"
                  value={provName}
                  onChange={(e) => setProvName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <select
                  value={provType}
                  onChange={(e) => setProvType(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="agency">Nursing Agency</option>
                  <option value="doctor">Registered Doctor</option>
                  <option value="hospital">Hospital</option>
                  <option value="clinic">Outpatient Clinic</option>
                  <option value="pharmacy">Licensed Pharmacy</option>
                  <option value="equipment_vendor">Medical Equipment Vendor</option>
                  <option value="ambulance">Ambulance Partner</option>
                </select>
                <input
                  type="text"
                  required
                  placeholder="KPME / KMC / Drug Licence Registration No."
                  value={provReg}
                  onChange={(e) => setProvReg(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <select
                  value={provLocality}
                  onChange={(e) => setProvLocality(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option>Indiranagar</option>
                  <option>Koramangala</option>
                  <option>Jayanagar</option>
                  <option>HSR Layout</option>
                  <option>Whitefield</option>
                  <option>Malleswaram</option>
                </select>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
                >
                  Verify & Add to Marketplace
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: IMMUTABLE AUDIT LOGS & 1 CRORE USER ARCHITECTURE */}
      {tab === 'audit_scale' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-teal-700" />
              <h2 className="text-lg font-semibold text-slate-900">Immutable Audit Logs</h2>
            </div>
            <div className="mt-4 max-h-96 overflow-y-auto divide-y divide-slate-100 text-xs">
              {(workspace?.auditLogs || []).map((log) => (
                <div key={log.id} className="py-2.5">
                  <div className="flex justify-between font-mono text-slate-900">
                    <span>{log.action}</span>
                    <span className="text-slate-500">{new Date(log.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="text-slate-600">
                    Actor: <span className="font-mono">{log.actorKarncareId}</span> · {log.entityType}: {log.entityId}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
            <h2 className="text-lg font-semibold text-slate-900">1 Crore (10M) Users Capacity Architecture</h2>
            <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-600">
              <div>
                <strong className="text-slate-900">Database & Region:</strong> Cloud SQL PostgreSQL provisioned in{' '}
                <span className="font-mono text-slate-900">asia-south1</span> (Mumbai/India) with UUID primary keys,
                integer paise financial columns, and indexed geospatial/booking lookup paths.
              </div>
              <div>
                <strong className="text-slate-900">Traffic & Concurrency Model:</strong> 10M registered users → ~600K
                DAU, ~45K peak concurrent sessions, ~3,500 req/s peak provider search & location pings handled via
                stateless horizontal Cloud Run services, Redis geo-cache, and PgBouncer connection pooling.
              </div>
              <div>
                <strong className="text-slate-900">Resilience & Idempotency:</strong> Idempotent booking/payment
                keys, read-replica separation for Admin/Finance analytics, async FCM/OTP worker queues, and graceful
                offline emergency calling fallback (<span className="font-mono">112 / 108</span>).
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Authenticated Inline Staff Document Preview Modal (avoids window.open) */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-slate-900">{previewDoc.fileName}</div>
                <div className="font-mono text-[11px] text-slate-500">{previewDoc.mimeType}</div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewDoc.objectUrl}
                  download={previewDoc.fileName}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={closePreviewModal}
                  className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
                  aria-label="Close document preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-slate-100 p-4">
              {previewDoc.mimeType === 'application/pdf' ? (
                <iframe
                  title={previewDoc.fileName}
                  src={previewDoc.objectUrl}
                  className="h-[72vh] w-full rounded-lg border border-slate-200 bg-white"
                />
              ) : (
                <img
                  src={previewDoc.objectUrl}
                  alt={previewDoc.fileName}
                  className="mx-auto max-h-[72vh] rounded-lg border border-slate-200 bg-white object-contain"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
