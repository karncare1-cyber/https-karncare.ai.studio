import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, MapPin, ShieldAlert, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';

export const INCIDENT_TYPE_OPTIONS: Array<{ value: string; label: string; hint: string }> = [
  {
    value: 'ambulance_medical',
    label: 'Ambulance / Medical Emergency',
    hint: 'Acute patient deterioration, cardiac/respiratory distress, or urgent hospital transfer',
  },
  {
    value: 'police_safety',
    label: 'Police / Personal Safety Threat',
    hint: 'Immediate threat, violence, verbal abuse, or unsafe duty environment',
  },
  {
    value: 'patient_fall_clinical',
    label: 'Patient Fall / Clinical Incident',
    hint: 'Unassisted fall, bleeding, IV dislodgement, or sudden vitals drop',
  },
  {
    value: 'harassment_unsafe_site',
    label: 'Harassment / Misconduct at Site',
    hint: 'Inappropriate behaviour or boundary violation requiring safe exit',
  },
  {
    value: 'medication_equipment_failure',
    label: 'Medication / Equipment Failure',
    hint: 'Oxygen concentrator failure, suction malfunction, or wrong medication discrepancy',
  },
  {
    value: 'general_sos',
    label: 'General SOS / Urgent Control Room Callback',
    hint: 'Urgent clinical coordinator or family escalation required',
  },
];

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

interface SosIncidentModalProps {
  initialType?: string;
  staffId?: string;
  staffCode?: string;
  bookingId?: string;
  dutySessionId?: string;
  initialLat: number;
  initialLng: number;
  onClose: () => void;
  onSubmitted: (summary: { reportCode: string; alertCode?: string }) => void;
}

export const SosIncidentModal: React.FC<SosIncidentModalProps> = ({
  initialType = 'ambulance_medical',
  staffId,
  staffCode,
  bookingId,
  dutySessionId,
  initialLat,
  initialLng,
  onClose,
  onSubmitted,
}) => {
  const { workspace, apiFetch, refreshWorkspace } = useAuth();
  const [incidentType, setIncidentType] = useState(initialType);
  const [severity, setSeverity] = useState<'critical' | 'high' | 'moderate'>('critical');
  const [incidentTimeLocal, setIncidentTimeLocal] = useState(() => toLocalDateTimeInput(new Date()));
  const [lat, setLat] = useState(initialLat);
  const [lng, setLng] = useState(initialLng);
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string>('Acquiring live GPS fix...');
  const [locationSummary, setLocationSummary] = useState('');
  const [description, setDescription] = useState('');
  const [immediateActionTaken, setImmediateActionTaken] = useState('');
  const [triggerSosAlert, setTriggerSosAlert] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const currentRole = workspace?.currentUser.role || 'customer';
  const canFileReport = ['staff', 'operations', 'super_admin'].includes(currentRole);

  const captureLiveGps = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation unavailable in browser — using site coordinates.');
      return;
    }
    setGpsStatus('Capturing high-accuracy GPS...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(Number(pos.coords.latitude.toFixed(6)));
        setLng(Number(pos.coords.longitude.toFixed(6)));
        setGpsAccuracyMeters(Math.round(pos.coords.accuracy));
        setGpsStatus(`Live GPS locked (±${Math.round(pos.coords.accuracy)}m)`);
      },
      () => {
        setGpsStatus('Browser GPS permission denied — using duty site Bengaluru coordinates.');
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 0 }
    );
  };

  useEffect(() => {
    captureLiveGps();
  }, []);

  const handleSwitchToStaff = async () => {
    setSubmitting(true);
    setErr(null);
    try {
      await apiFetch('/api/v1/auth/profile', {
        method: 'POST',
        body: JSON.stringify({ role: 'staff' }),
      });
      await refreshWorkspace();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Unable to switch role');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!description.trim()) {
      setErr('Please enter a factual description of the incident.');
      return;
    }

    setSubmitting(true);
    setErr(null);
    try {
      const parsedIsoTime = new Date(incidentTimeLocal).toISOString();
      const res = await apiFetch('/api/v1/incident-reports', {
        method: 'POST',
        body: JSON.stringify({
          staffId,
          bookingId,
          dutySessionId,
          incidentType,
          severity,
          incidentTime: parsedIsoTime,
          lat: Number(lat),
          lng: Number(lng),
          gpsAccuracyMeters,
          locationSummary: locationSummary.trim(),
          description: description.trim(),
          immediateActionTaken: immediateActionTaken.trim(),
          triggerSosAlert,
        }),
      });
      await refreshWorkspace();
      onSubmitted({
        reportCode: res.incidentReport.reportCode,
        alertCode: res.emergencyAlert?.alertCode,
      });
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed to save SOS incident report');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-red-200 bg-white">
        <div className="flex items-center justify-between border-b border-red-100 bg-red-50 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 text-red-700" />
            <div>
              <div className="font-mono text-[11px] font-semibold text-red-800">
                STAFF SOS INCIDENT REPORT · {staffCode || 'KCS-STAFF'}
              </div>
              <h3 className="text-base font-bold text-slate-900">
                Log Emergency / Clinical Incident Report
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-red-200 bg-white p-1.5 text-slate-600 hover:bg-red-100"
            aria-label="Close SOS incident report modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-6 py-5 text-xs">
          {!canFileReport && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-amber-900">
              <span>
                Active role is <strong>{currentRole.toUpperCase()}</strong>. Switch to Staff role to submit into{' '}
                <span className="font-mono">incident_reports</span>.
              </span>
              <button
                type="button"
                disabled={submitting}
                onClick={handleSwitchToStaff}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Switch Role to Staff
              </button>
            </div>
          )}

          {err && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-900">{err}</div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block font-semibold text-slate-800">Incident Type</label>
              <select
                value={incidentType}
                onChange={(e) => setIncidentType(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {INCIDENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <div className="mt-1 text-[11px] text-slate-500">
                {INCIDENT_TYPE_OPTIONS.find((o) => o.value === incidentType)?.hint}
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-800">Severity Level</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as 'critical' | 'high' | 'moderate')}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="critical">Critical — Immediate SOS / Life or Safety Risk</option>
                <option value="high">High — Urgent Clinical / Ops Escalation</option>
                <option value="moderate">Moderate — Documented Duty Incident</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-1 font-semibold text-slate-800">
                  <Clock className="h-3.5 w-3.5 text-teal-700" />
                  Incident Time
                </label>
                <button
                  type="button"
                  onClick={() => setIncidentTimeLocal(toLocalDateTimeInput(new Date()))}
                  className="text-[11px] font-medium text-teal-700 hover:underline"
                >
                  Set to Now
                </button>
              </div>
              <input
                type="datetime-local"
                required
                value={incidentTimeLocal}
                onChange={(e) => setIncidentTimeLocal(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums"
              />
              <div className="mt-1 font-mono text-[10px] text-slate-500">
                UTC: {new Date(incidentTimeLocal).toISOString()}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-1 font-semibold text-slate-800">
                  <MapPin className="h-3.5 w-3.5 text-red-700" />
                  GPS Coordinates
                </label>
                <button
                  type="button"
                  onClick={captureLiveGps}
                  className="text-[11px] font-medium text-teal-700 hover:underline"
                >
                  Refresh Live GPS
                </button>
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.000001"
                  required
                  value={lat}
                  onChange={(e) => setLat(Number(e.target.value))}
                  aria-label="Latitude"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs tabular-nums"
                />
                <input
                  type="number"
                  step="0.000001"
                  required
                  value={lng}
                  onChange={(e) => setLng(Number(e.target.value))}
                  aria-label="Longitude"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs tabular-nums"
                />
              </div>
              <div className="mt-1 text-[10px] text-slate-600">{gpsStatus}</div>
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-800">Site / Landmark Details (Optional)</label>
            <input
              type="text"
              placeholder="e.g., 12th Main Indiranagar, patient bedroom floor 2..."
              value={locationSummary}
              onChange={(e) => setLocationSummary(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-800">Incident Description *</label>
            <textarea
              rows={3}
              required
              placeholder="Document exactly what happened, people involved, vitals/observations, or safety hazard..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-800">Immediate Action Taken</label>
            <input
              type="text"
              placeholder="e.g., Called 108 ambulance, checked SpO2/BP, moved to safe lobby..."
              value={immediateActionTaken}
              onChange={(e) => setImmediateActionTaken(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
          </div>

          <label className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2.5 text-xs text-red-900">
            <input
              type="checkbox"
              checked={triggerSosAlert}
              onChange={(e) => setTriggerSosAlert(e.target.checked)}
              className="h-4 w-4 rounded border-red-300 text-red-700"
            />
            <span className="font-medium">
              Also dispatch an active SOS Alert to the Karncare Bengaluru Control Room immediately
            </span>
          </label>

          <div className="flex items-center justify-between border-t border-slate-200 pt-3">
            <span className="text-[11px] text-slate-500">
              For life-threatening emergencies, also call <strong className="font-mono">112</strong> or{' '}
              <strong className="font-mono">108</strong> directly.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canFileReport || submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {submitting ? 'Saving Report...' : 'Submit SOS Incident Report'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
