import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  formatPaise,
  type AdminAnalyticsPayload,
  type MarketplaceProvider,
  type MarketplaceService,
  type MarketplaceStaff,
  type WorkspaceData,
} from '../types/karncare.ts';

interface DashboardAnalyticsProps {
  workspace: WorkspaceData | null;
  marketplace: {
    providers: MarketplaceProvider[];
    staff: MarketplaceStaff[];
    services: MarketplaceService[];
  };
  isOpsOrAdmin: boolean;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
}

type StatusFilter = 'all' | 'completed' | 'active';
type TrendView = 'date' | 'locality';

interface ChartTooltipPayloadItem {
  name?: string;
  value?: number;
  color?: string;
  dataKey?: string;
  payload?: Record<string, unknown>;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: ChartTooltipPayloadItem[];
  label?: string;
  mode: 'trends' | 'ledger' | 'staff';
}

const formatInrCompact = (inr: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(inr);

const AnalyticsTooltip: React.FC<CustomTooltipProps> = ({ active, payload, label, mode }) => {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload || {};

  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs shadow-sm">
      <div className="font-semibold text-slate-900">{label}</div>
      <div className="mt-1.5 space-y-1">
        {payload.map((entry, idx) => {
          const val = Number(entry.value ?? 0);
          const isCurrency =
            entry.dataKey === 'grossRevenueInr' ||
            entry.dataKey === 'platformRevenueInr' ||
            entry.dataKey === 'totalInr';
          return (
            <div key={`${entry.dataKey || idx}`} className="flex items-center justify-between gap-4">
              <span className="text-slate-600">{entry.name}:</span>
              <span className="font-mono font-semibold tabular-nums text-slate-900">
                {isCurrency ? formatInrCompact(val) : val}
              </span>
            </div>
          );
        })}
        {mode === 'ledger' && Number(row.entryCount ?? 0) > 0 && (
          <div className="border-t border-slate-100 pt-1 text-[11px] text-slate-500">
            Entries: {String(row.entryCount)}
            {Number(row.pendingCheckerCount ?? 0) > 0
              ? ` · Pending Checker: ${String(row.pendingCheckerCount)}`
              : ''}
          </div>
        )}
      </div>
    </div>
  );
};

function computeWorkspaceAnalytics(
  workspace: WorkspaceData | null,
  marketplaceStaff: MarketplaceStaff[],
  statusFilter: StatusFilter
): AdminAnalyticsPayload {
  const allBookings = workspace?.bookings || [];
  const allLedgers = workspace?.ledgerEntries || [];
  const activeAlerts = (workspace?.emergencyAlerts || []).filter((a) => a.status === 'active');

  const filteredBookings = allBookings.filter((b) => {
    if (statusFilter === 'completed') return b.status === 'completed';
    if (statusFilter === 'active') {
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
    const dateKey = Number.isNaN(dt.getTime()) ? 'Unknown' : dt.toISOString().slice(0, 10);
    const label = Number.isNaN(dt.getTime())
      ? 'Unknown'
      : dt.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
    const curr = trendMap.get(dateKey) ?? {
      date: dateKey,
      label,
      totalBookings: 0,
      completedBookings: 0,
      activeBookings: 0,
      grossRevenuePaise: 0,
      platformRevenuePaise: 0,
    };
    curr.totalBookings += 1;
    if (b.status === 'completed') curr.completedBookings += 1;
    if (['confirmed', 'active_duty', 'replacement_pending'].includes(b.status)) curr.activeBookings += 1;
    curr.grossRevenuePaise += Number(b.totalPaise || 0);
    curr.platformRevenuePaise += Number(b.platformFeePaise || 0);
    trendMap.set(dateKey, curr);

    const locKey = b.locality || 'Bengaluru';
    const loc = localityMap.get(locKey) ?? {
      locality: locKey,
      bookingsCount: 0,
      completedBookings: 0,
      grossRevenuePaise: 0,
    };
    loc.bookingsCount += 1;
    if (b.status === 'completed') loc.completedBookings += 1;
    loc.grossRevenuePaise += Number(b.totalPaise || 0);
    localityMap.set(locKey, loc);
  }

  const bookingTrends = Array.from(trendMap.values())
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => ({
      ...r,
      grossRevenueInr: Math.round(r.grossRevenuePaise / 100),
      platformRevenueInr: Math.round(r.platformRevenuePaise / 100),
    }));

  const bookingsByLocality = Array.from(localityMap.values())
    .sort((a, b) => b.grossRevenuePaise - a.grossRevenuePaise)
    .map((r) => ({
      ...r,
      grossRevenueInr: Math.round(r.grossRevenuePaise / 100),
    }));

  const ledgerMeta = [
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
    const totalPaise = matching.reduce((sum, l) => sum + Number(l.amountPaise || 0), 0);
    return {
      ledgerType: type,
      label,
      entryCount: matching.length,
      totalPaise,
      totalInr: Math.round(totalPaise / 100),
      pendingCheckerCount: matching.filter((l) => l.makerCheckerStatus === 'pending_checker').length,
    };
  });

  const staffOrder = [
    { category: 'bsc_nursing', label: 'BSc Nursing' },
    { category: 'gnm', label: 'GNM Nurse' },
    { category: 'anm', label: 'ANM Nurse' },
    { category: 'trained_caregiver', label: 'Trained Caregiver' },
    { category: 'caretaker', label: 'Home Caretaker' },
    { category: 'registered_nurse', label: 'Registered Nurse' },
  ];

  const staffByCategory = staffOrder
    .map(({ category, label }) => {
      const matching = marketplaceStaff.filter((s) => s.category === category);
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
    .filter((r) => r.totalCount > 0 || r.category !== 'registered_nurse');

  const grossRevenuePaise = filteredBookings.reduce((sum, b) => sum + Number(b.totalPaise || 0), 0);
  const platformRevenuePaise = allLedgers
    .filter((l) => l.ledgerType === 'platform_revenue')
    .reduce((sum, l) => sum + Number(l.amountPaise || 0), 0);

  return {
    generatedAt: new Date().toISOString(),
    filterStatus: statusFilter,
    summary: {
      totalBookings: filteredBookings.length,
      completedBookings: filteredBookings.filter((b) => b.status === 'completed').length,
      activeBookings: filteredBookings.filter((b) =>
        ['confirmed', 'active_duty', 'replacement_pending'].includes(b.status)
      ).length,
      grossRevenuePaise,
      platformRevenuePaise,
      totalStaffCount: marketplaceStaff.length,
      verifiedStaffCount: marketplaceStaff.filter((s) => s.verificationStatus === 'verified').length,
      activeStaffCount: marketplaceStaff.filter((s) => s.availabilityStatus === 'on_duty').length,
      availableStaffCount: marketplaceStaff.filter((s) => s.availabilityStatus === 'available').length,
      offDutyStaffCount: marketplaceStaff.filter((s) => s.availabilityStatus === 'off_duty').length,
      replacementPendingStaffCount: marketplaceStaff.filter(
        (s) => s.availabilityStatus === 'replacement_pending'
      ).length,
      activeSosCount: activeAlerts.length,
    },
    bookingTrends,
    bookingsByLocality,
    revenueByLedger,
    staffByCategory,
  };
}

export const DashboardAnalytics: React.FC<DashboardAnalyticsProps> = ({
  workspace,
  marketplace,
  isOpsOrAdmin,
  apiFetch,
}) => {
  const { availabilitySyncTick } = useAuth();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [trendView, setTrendView] = useState<TrendView>('date');
  const [serverAnalytics, setServerAnalytics] = useState<AdminAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    if (!isOpsOrAdmin) {
      setServerAnalytics(null);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const payload = await apiFetch<AdminAnalyticsPayload>(
        `/api/v1/admin/analytics?status=${statusFilter}`
      );
      setServerAnalytics(payload);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch analytics metrics');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, isOpsOrAdmin, statusFilter]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics, availabilitySyncTick]);

  const fallbackAnalytics = useMemo(
    () => computeWorkspaceAnalytics(workspace, marketplace.staff, statusFilter),
    [workspace, marketplace.staff, statusFilter]
  );

  const analytics = isOpsOrAdmin && serverAnalytics ? serverAnalytics : fallbackAnalytics;
  const utilizationPct =
    analytics.summary.totalStaffCount > 0
      ? Math.round((analytics.summary.activeStaffCount / analytics.summary.totalStaffCount) * 100)
      : 0;
  const takeRatePct =
    analytics.summary.grossRevenuePaise > 0
      ? ((analytics.summary.platformRevenuePaise / analytics.summary.grossRevenuePaise) * 100).toFixed(1)
      : '0.0';

  const trendChartData =
    trendView === 'date'
      ? analytics.bookingTrends.map((d) => ({
          name: d.label,
          bookingsCount: d.totalBookings,
          completedBookings: d.completedBookings,
          grossRevenueInr: d.grossRevenueInr,
          platformRevenueInr: d.platformRevenueInr,
        }))
      : analytics.bookingsByLocality.map((l) => ({
          name: l.locality,
          bookingsCount: l.bookingsCount,
          completedBookings: l.completedBookings,
          grossRevenueInr: l.grossRevenueInr,
        }));

  return (
    <div className="space-y-6">
      {/* Control Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-6 py-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Real-Time Operational & Financial Analytics
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            {isOpsOrAdmin
              ? `Live PostgreSQL aggregation · Updated ${new Date(analytics.generatedAt).toLocaleTimeString('en-IN')}`
              : 'Workspace snapshot active · Switch role to OPERATIONS or SUPER ADMIN above for full cross-account Cloud SQL telemetry'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { id: 'all', label: 'All Bookings' },
                { id: 'completed', label: 'Completed' },
                { id: 'active', label: 'Active & Confirmed' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`rounded-md px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  statusFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadAnalytics}
            disabled={loading || !isOpsOrAdmin}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing...' : 'Refresh Telemetry'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
          {error}
        </div>
      )}

      {/* 4-Column Analytical Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Gross Booking Volume</div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {formatPaise(analytics.summary.grossRevenuePaise)}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            Across {analytics.summary.totalBookings} booking(s)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Platform Facilitation Revenue</div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-teal-700">
            {formatPaise(analytics.summary.platformRevenuePaise)}
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            Effective platform share: {takeRatePct}%
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Active On-Duty Staff</div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {analytics.summary.activeStaffCount}{' '}
            <span className="text-sm font-normal text-slate-500">
              / {analytics.summary.totalStaffCount}
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            {utilizationPct}% on-duty · {analytics.summary.availableStaffCount} available ·{' '}
            {analytics.summary.offDutyStaffCount ?? 0} off-duty
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs font-medium text-slate-500">Duty Completion & Escalations</div>
          <div className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-slate-900">
            {analytics.summary.completedBookings}{' '}
            <span className="text-sm font-normal text-slate-500">completed</span>
          </div>
          <div className="mt-1 text-xs text-slate-600 tabular-nums">
            {analytics.summary.activeBookings} active · {analytics.summary.replacementPendingStaffCount}{' '}
            replacement pending
          </div>
        </div>
      </div>

      {/* Primary Charts Grid: Booking/Revenue Trends + Active Staff Capacity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Booking Trends & Gross Revenue (ComposedChart) */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Booking Volume & Gross Revenue Trends
              </h3>
              <p className="text-xs text-slate-500">
                Scheduled service demand paired with gross INR billed
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setTrendView('date')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                  trendView === 'date' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                By Date
              </button>
              <button
                type="button"
                onClick={() => setTrendView('locality')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                  trendView === 'locality' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                By Locality
              </button>
            </div>
          </div>

          {loading ? (
            <div className="mt-4 h-72 w-full animate-pulse rounded-lg bg-slate-100" />
          ) : trendChartData.length === 0 ? (
            <div className="mt-4 flex h-72 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
              No bookings match the selected status filter.
            </div>
          ) : (
            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trendChartData} margin={{ top: 10, right: 16, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    allowDecimals={false}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={32}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                  />
                  <Tooltip content={<AnalyticsTooltip mode="trends" />} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar
                    yAxisId="left"
                    dataKey="bookingsCount"
                    name="Total Bookings"
                    fill="#0F766E"
                    radius={[4, 4, 0, 0]}
                    barSize={28}
                  />
                  <Area
                    yAxisId="right"
                    type="monotone"
                    dataKey="grossRevenueInr"
                    name="Gross Revenue (INR)"
                    fill="#CCFBF1"
                    stroke="#0F172A"
                    strokeWidth={2}
                    fillOpacity={0.35}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Active Staff Counts & Duty Status by Clinical Category */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="border-b border-slate-100 pb-4">
            <h3 className="text-base font-semibold text-slate-900">
              Active Staff Counts & Roster Availability
            </h3>
            <p className="text-xs text-slate-500">
              Live clinical category capacity across active, available, and pending handover
            </p>
          </div>

          {loading ? (
            <div className="mt-4 h-72 w-full animate-pulse rounded-lg bg-slate-100" />
          ) : analytics.staffByCategory.length === 0 ? (
            <div className="mt-4 flex h-72 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
              No staff profiles found in roster.
            </div>
          ) : (
            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={analytics.staffByCategory}
                  margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: '#64748B', fontSize: 10 }}
                    axisLine={{ stroke: '#CBD5E1' }}
                    tickLine={false}
                    interval={0}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#64748B', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    width={28}
                  />
                  <Tooltip content={<AnalyticsTooltip mode="staff" />} />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar
                    dataKey="onDutyCount"
                    name="On-Duty"
                    stackId="roster"
                    fill="#0F766E"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="availableCount"
                    name="Available"
                    stackId="roster"
                    fill="#64748B"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="offDutyCount"
                    name="Off-Duty"
                    stackId="roster"
                    fill="#CBD5E1"
                    radius={[0, 0, 0, 0]}
                  />
                  <Bar
                    dataKey="replacementPendingCount"
                    name="Replacement Pending"
                    stackId="roster"
                    fill="#D97706"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Segregated 8-Ledger Financial Distribution */}
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Segregated 8-Ledger Financial Distribution (INR)
            </h3>
            <p className="text-xs text-slate-500">
              Independent ledger totals tracking customer collections, staff payouts, partner commissions, and platform fees
            </p>
          </div>
          <div className="font-mono text-xs tabular-nums text-slate-600">
            Verified Staff: {analytics.summary.verifiedStaffCount} · Active SOS Alerts:{' '}
            {analytics.summary.activeSosCount}
          </div>
        </div>

        {loading ? (
          <div className="mt-4 h-72 w-full animate-pulse rounded-lg bg-slate-100" />
        ) : (
          <div className="mt-4 h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={analytics.revenueByLedger}
                margin={{ top: 10, right: 20, left: 10, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={{ stroke: '#CBD5E1' }}
                  tickLine={false}
                  interval={0}
                />
                <YAxis
                  tickFormatter={(v) => `₹${Math.round(Number(v))}`}
                  tick={{ fill: '#64748B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={60}
                />
                <Tooltip content={<AnalyticsTooltip mode="ledger" />} />
                <Bar dataKey="totalInr" name="Ledger Volume (INR)" radius={[4, 4, 0, 0]} barSize={36}>
                  {analytics.revenueByLedger.map((entry) => (
                    <Cell
                      key={entry.ledgerType}
                      fill={
                        entry.ledgerType === 'platform_revenue'
                          ? '#0F766E'
                          : entry.ledgerType === 'refund'
                            ? '#DC2626'
                            : entry.pendingCheckerCount > 0
                              ? '#D97706'
                              : '#1E293B'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
};
