import React, { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, CheckCircle2, ChevronLeft, ChevronRight, Clock, XCircle } from 'lucide-react';
import {
  SHIFT_SLOT_OPTIONS,
  type MarketplaceStaff,
  type StaffShiftRequestRecord,
  type WorkspaceData,
} from '../types/karncare.ts';

interface ShiftCalendarProps {
  staffList: MarketplaceStaff[];
  defaultStaffId?: string;
  workspace: WorkspaceData | null;
  canSubmit: boolean;
  apiFetch: <T = any>(url: string, options?: RequestInit) => Promise<T>;
  onSwitchToStaff: () => Promise<void>;
  onUpdated: () => Promise<void>;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const ShiftCalendar: React.FC<ShiftCalendarProps> = ({
  staffList,
  defaultStaffId,
  workspace,
  canSubmit,
  apiFetch,
  onSwitchToStaff,
  onUpdated,
}) => {
  const today = useMemo(() => new Date(), []);
  const [cursorMonth, setCursorMonth] = useState<Date>(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const tomorrow = new Date(today.getTime() + 24 * 3600 * 1000);
    return toIsoDate(tomorrow);
  });
  const [selectedStaffId, setSelectedStaffId] = useState<string>(defaultStaffId || '');
  const [requestType, setRequestType] = useState<'shift_slot' | 'day_off'>('shift_slot');
  const [shiftSlot, setShiftSlot] = useState<string>('day_12h');
  const [startTime, setStartTime] = useState<string>('08:00');
  const [endTime, setEndTime] = useState<string>('20:00');
  const [reason, setReason] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const activeStaff =
    staffList.find((s) => s.id === selectedStaffId) ||
    staffList.find((s) => s.id === defaultStaffId) ||
    staffList[0];

  const staffShiftRequests: StaffShiftRequestRecord[] = useMemo(() => {
    const all = workspace?.staffShiftRequests || [];
    if (!activeStaff) return all;
    return all.filter((r) => r.staffId === activeStaff.id);
  }, [workspace?.staffShiftRequests, activeStaff]);

  const bookingsByDate = useMemo(() => {
    const map = new Map<string, number>();
    if (!activeStaff) return map;
    for (const b of workspace?.bookings || []) {
      if (b.assignedStaffId !== activeStaff.id || b.status === 'cancelled') continue;
      const dt = new Date(b.scheduledStart || b.createdAt);
      if (Number.isNaN(dt.getTime())) continue;
      const key = toIsoDate(dt);
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [workspace?.bookings, activeStaff]);

  const requestsByDate = useMemo(() => {
    const map = new Map<string, StaffShiftRequestRecord[]>();
    for (const req of staffShiftRequests) {
      if (req.status === 'cancelled') continue;
      const list = map.get(req.requestDate) ?? [];
      list.push(req);
      map.set(req.requestDate, list);
    }
    return map;
  }, [staffShiftRequests]);

  const calendarCells = useMemo(() => {
    const year = cursorMonth.getFullYear();
    const month = cursorMonth.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // Monday-first offset: Mon=0 ... Sun=6
    const startOffset = (firstDayOfMonth.getDay() + 6) % 7;

    const cells: Array<{ dateKey: string | null; dayNumber: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateKey: null, dayNumber: null });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const cellDate = new Date(year, month, day);
      cells.push({ dateKey: toIsoDate(cellDate), dayNumber: day });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ dateKey: null, dayNumber: null });
    }
    return cells;
  }, [cursorMonth]);

  const handleRequestTypeChange = (nextType: 'shift_slot' | 'day_off') => {
    setRequestType(nextType);
    if (nextType === 'day_off') {
      setShiftSlot('full_day_off');
      setStartTime('00:00');
      setEndTime('23:59');
    } else {
      const preset = SHIFT_SLOT_OPTIONS.find((o) => o.id === 'day_12h')!;
      setShiftSlot(preset.id);
      setStartTime(preset.startTime);
      setEndTime(preset.endTime);
    }
  };

  const handlePresetSlot = (slotId: string) => {
    setShiftSlot(slotId);
    const found = SHIFT_SLOT_OPTIONS.find((o) => o.id === slotId);
    if (found) {
      setStartTime(found.startTime);
      setEndTime(found.endTime);
    }
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStaff) return;
    setSubmitting(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch('/api/v1/staff/shift-requests', {
        method: 'POST',
        body: JSON.stringify({
          staffId: activeStaff.id,
          requestType,
          requestDate: selectedDate,
          shiftSlot,
          startTime,
          endTime,
          reason:
            reason.trim() ||
            (requestType === 'shift_slot'
              ? `Requested ${shiftSlot.replace(/_/g, ' ')} availability slot`
              : ''),
        }),
      });
      setReason('');
      await onUpdated();
      setMsg(
        `Request ${res.shiftRequest.requestCode} for ${selectedDate} submitted for Operations Admin approval.`
      );
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Unable to submit shift request');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelRequest = async (id: string) => {
    setSubmitting(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiFetch(`/api/v1/staff/shift-requests/${id}/cancel`, {
        method: 'PATCH',
      });
      await onUpdated();
      setMsg(`Request ${res.shiftRequest.requestCode} cancelled.`);
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Unable to cancel shift request');
    } finally {
      setSubmitting(false);
    }
  };

  const monthLabel = cursorMonth.toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
  const todayIso = toIsoDate(today);
  const selectedDayRequests = requestsByDate.get(selectedDate) || [];
  const selectedDayBookings = bookingsByDate.get(selectedDate) || 0;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-4 w-4 text-teal-700" />
            <h2 className="text-lg font-semibold text-slate-900">
              Staff Shift Calendar & Leave Request Planner
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Select any calendar date to request preferred duty time slots or days off. Operations Control Room reviews and approves schedule requests.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Select staff member for shift calendar"
            value={activeStaff?.id || ''}
            onChange={(e) => setSelectedStaffId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-900 focus:border-teal-700 focus:bg-white focus:outline-none"
          >
            {staffList.map((st) => (
              <option key={st.id} value={st.id}>
                {st.fullName} ({st.staffCode})
              </option>
            ))}
          </select>
        </div>
      </div>

      {!canSubmit && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <span>
            Switch to <strong>STAFF</strong> role to submit new shift slot or day-off requests from this calendar.
          </span>
          <button
            type="button"
            onClick={onSwitchToStaff}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Switch Role to Staff
          </button>
        </div>
      )}

      {msg && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          {msg}
        </div>
      )}
      {err && (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-900">
          {err}
        </div>
      )}

      <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Monthly Calendar Grid */}
        <div className="lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">{monthLabel}</h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setCursorMonth(
                    (d) => new Date(d.getFullYear(), d.getMonth() - 1, 1)
                  )
                }
                aria-label="Previous month"
                className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCursorMonth(new Date(today.getFullYear(), today.getMonth(), 1));
                  setSelectedDate(todayIso);
                }}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() =>
                  setCursorMonth(
                    (d) => new Date(d.getFullYear(), d.getMonth() + 1, 1)
                  )
                }
                aria-label="Next month"
                className="rounded-md border border-slate-300 bg-white p-1.5 text-slate-700 hover:bg-slate-50"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-500">
            {WEEKDAYS.map((wd) => (
              <div key={wd} className="py-1">
                {wd}
              </div>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-1">
            {calendarCells.map((cell, idx) => {
              if (!cell.dateKey || !cell.dayNumber) {
                return <div key={`empty-${idx}`} className="h-16 rounded-lg bg-slate-50/60" />;
              }
              const dayReqs = requestsByDate.get(cell.dateKey) || [];
              const dayBookings = bookingsByDate.get(cell.dateKey) || 0;
              const isSelected = cell.dateKey === selectedDate;
              const isToday = cell.dateKey === todayIso;
              const topReq = dayReqs[0];

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => setSelectedDate(cell.dateKey!)}
                  className={`flex h-16 flex-col justify-between rounded-lg border p-1.5 text-left transition-colors ${
                    isSelected
                      ? 'border-teal-700 bg-teal-50/70'
                      : isToday
                        ? 'border-slate-400 bg-white'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-mono text-xs tabular-nums ${
                        isSelected
                          ? 'font-bold text-teal-800'
                          : isToday
                            ? 'font-bold text-slate-900'
                            : 'text-slate-700'
                      }`}
                    >
                      {cell.dayNumber}
                    </span>
                    {dayBookings > 0 && (
                      <span className="font-mono text-[10px] font-semibold text-teal-700">
                        {dayBookings}B
                      </span>
                    )}
                  </div>

                  {topReq && (
                    <div
                      className={`truncate font-mono text-[10px] font-medium ${
                        topReq.status === 'approved'
                          ? topReq.requestType === 'day_off'
                            ? 'text-slate-700'
                            : 'text-emerald-700'
                          : topReq.status === 'rejected'
                            ? 'text-red-700'
                            : 'text-amber-700'
                      }`}
                    >
                      {topReq.requestType === 'day_off' ? 'OFF' : topReq.startTime}
                      {dayReqs.length > 1 ? ` +${dayReqs.length - 1}` : ''}
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-4 text-[11px] text-slate-500">
            <span>Amber time: Pending Approval</span>
            <span>Green time: Approved Shift</span>
            <span>Slate OFF: Approved Day Off</span>
            <span>B: Assigned Booking</span>
          </div>
        </div>

        {/* Right Panel: Submit Time Slot / Day-Off Request */}
        <form
          onSubmit={handleSubmitRequest}
          className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4 lg:col-span-5"
        >
          <div className="border-b border-slate-200 pb-3">
            <div className="text-[11px] font-medium text-teal-700">Selected Calendar Date</div>
            <div className="mt-0.5 flex items-baseline justify-between">
              <span className="font-mono text-base font-semibold tabular-nums text-slate-900">
                {selectedDate}
              </span>
              <span className="text-[11px] text-slate-500">
                {selectedDayBookings} booked · {selectedDayRequests.length} request(s)
              </span>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700">Request Category</label>
            <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 p-1">
              <button
                type="button"
                onClick={() => handleRequestTypeChange('shift_slot')}
                className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                  requestType === 'shift_slot'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Shift Time Slot
              </button>
              <button
                type="button"
                onClick={() => handleRequestTypeChange('day_off')}
                className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                  requestType === 'day_off'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Day Off / Leave
              </button>
            </div>
          </div>

          {requestType === 'shift_slot' && (
            <div>
              <label className="block text-[11px] font-medium text-slate-700">Preferred Shift Slot</label>
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                {SHIFT_SLOT_OPTIONS.filter((o) => o.id !== 'full_day_off').map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handlePresetSlot(opt.id)}
                    className={`rounded-lg border px-2.5 py-2 text-left text-[11px] transition-colors ${
                      shiftSlot === opt.id
                        ? 'border-teal-700 bg-white font-semibold text-teal-800'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <div>{opt.label}</div>
                    <div className="font-mono text-[10px] text-slate-500">
                      {opt.startTime} – {opt.endTime}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-slate-700">Start Time</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => {
                  setStartTime(e.target.value);
                  if (requestType === 'shift_slot') setShiftSlot('custom_window');
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-700">End Time</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => {
                  setEndTime(e.target.value);
                  if (requestType === 'shift_slot') setShiftSlot('custom_window');
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-slate-700">
              {requestType === 'day_off'
                ? 'Reason for Day-Off Request (Required)'
                : 'Shift Notes / Locality Preference (Optional)'}
            </label>
            <textarea
              rows={2}
              required={requestType === 'day_off'}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                requestType === 'day_off'
                  ? 'Medical appointment, family commitment, rest cycle...'
                  : 'Preferred Bengaluru zone or clinical rotation notes...'
              }
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            />
          </div>

          <button
            type="submit"
            disabled={!canSubmit || submitting || !activeStaff}
            className="w-full rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting
              ? 'Submitting...'
              : requestType === 'day_off'
                ? 'Submit Day-Off Request for Approval'
                : 'Request Shift Time Slot'}
          </button>
        </form>
      </div>

      {/* Staff Schedule Requests Queue */}
      <div className="mt-6 border-t border-slate-100 pt-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-900">
            Submitted Shift Slot & Day-Off Requests ({staffShiftRequests.length})
          </h3>
          <span className="text-[11px] text-slate-500">
            Admin decisions reflect here automatically
          </span>
        </div>

        <div className="mt-2 divide-y divide-slate-100 text-xs">
          {staffShiftRequests.length === 0 ? (
            <p className="py-4 text-slate-500">
              No shift slot or leave requests submitted for this staff profile yet.
            </p>
          ) : (
            staffShiftRequests.map((req) => {
              const StatusIcon =
                req.status === 'approved'
                  ? CheckCircle2
                  : req.status === 'rejected' || req.status === 'cancelled'
                    ? XCircle
                    : Clock;
              const statusColor =
                req.status === 'approved'
                  ? 'text-emerald-700'
                  : req.status === 'rejected'
                    ? 'text-red-700'
                    : req.status === 'cancelled'
                      ? 'text-slate-400'
                      : 'text-amber-700';

              return (
                <div key={req.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900">
                      <span className="font-mono">{req.requestCode}</span>
                      <span className="text-slate-400">·</span>
                      <span>
                        {req.requestType === 'day_off' ? 'DAY OFF' : req.shiftSlot.replace(/_/g, ' ').toUpperCase()}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono tabular-nums text-teal-800">
                        {req.requestDate} ({req.startTime}–{req.endTime})
                      </span>
                    </div>
                    {req.reason && <div className="mt-0.5 text-slate-600">{req.reason}</div>}
                    {req.reviewNotes && (
                      <div className="mt-0.5 text-[11px] text-slate-700">
                        <strong>Admin Remarks:</strong> {req.reviewNotes}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <span className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold uppercase ${statusColor}`}>
                      <StatusIcon className="h-3.5 w-3.5" />
                      {req.status.replace(/_/g, ' ')}
                    </span>
                    {req.status === 'pending_approval' && canSubmit && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleCancelRequest(req.id)}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
