import React, { useCallback, useEffect, useState } from 'react';
import {
  Ambulance,
  CheckCircle2,
  LocateFixed,
  MapPin,
  PhoneCall,
  Radio,
  ShieldAlert,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { EmergencyDispatchRecord, EmergencyResponderOption } from '../types/karncare.ts';
import { maskMobileNumber } from '../utils/phone-mask.ts';

interface EmergencySosDispatchModalProps {
  onClose: () => void;
}

const EMERGENCY_CATEGORIES = [
  { id: 'medical_ambulance', label: 'Medical Emergency / Ambulance' },
  { id: 'cardiac_respiratory', label: 'Cardiac or Breathing Distress' },
  { id: 'trauma_fall', label: 'Severe Fall or Injury' },
  { id: 'home_patient_escalation', label: 'Home Patient Deterioration' },
] as const;

export const EmergencySosDispatchModal: React.FC<EmergencySosDispatchModalProps> = ({
  onClose,
}) => {
  const {
    firebaseUser,
    idToken,
    workspace,
    selectedServiceArea,
    detectedCoords,
    isManualLocationOverride,
    refreshWorkspace,
  } = useAuth();

  const initialLat =
    !isManualLocationOverride && detectedCoords ? detectedCoords.lat : selectedServiceArea.lat;
  const initialLng =
    !isManualLocationOverride && detectedCoords ? detectedCoords.lng : selectedServiceArea.lng;

  const [lat, setLat] = useState<number>(initialLat);
  const [lng, setLng] = useState<number>(initialLng);
  const [gpsAccuracyMeters, setGpsAccuracyMeters] = useState<number | null>(
    !isManualLocationOverride && detectedCoords ? detectedCoords.accuracyMeters : null
  );
  const [locationSource, setLocationSource] = useState<'browser_gps' | 'manual_hub' | 'fallback_hub'>(
    !isManualLocationOverride && detectedCoords
      ? 'browser_gps'
      : isManualLocationOverride
        ? 'manual_hub'
        : 'fallback_hub'
  );
  const [gpsStatusLabel, setGpsStatusLabel] = useState<string>(
    !isManualLocationOverride && detectedCoords
      ? `Browser GPS locked (${selectedServiceArea.label})`
      : isManualLocationOverride
        ? `Using selected service area (${selectedServiceArea.label})`
        : `Using ${selectedServiceArea.label} hub coordinates`
  );

  const [emergencyCategory, setEmergencyCategory] = useState<string>('medical_ambulance');
  const [callerPhone, setCallerPhone] = useState<string>(
    workspace?.currentUser?.mobile && !workspace.currentUser.mobile.includes('XXXX')
      ? workspace.currentUser.mobile
      : ''
  );
  const [notes, setNotes] = useState<string>('');

  const [loadingNearby, setLoadingNearby] = useState<boolean>(true);
  const [ambulances, setAmbulances] = useState<EmergencyResponderOption[]>([]);
  const [responders, setResponders] = useState<EmergencyResponderOption[]>([]);
  const [dispatchingMode, setDispatchingMode] = useState<'ambulance_dispatch' | 'nearby_responders' | null>(null);
  const [dispatchedRecord, setDispatchedRecord] = useState<EmergencyDispatchRecord | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchNearbyResponders = useCallback(async (targetLat: number, targetLng: number) => {
    setLoadingNearby(true);
    try {
      const res = await fetch(
        `/api/v1/emergency/nearby?lat=${encodeURIComponent(targetLat)}&lng=${encodeURIComponent(targetLng)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to locate nearby emergency responders');
      setAmbulances(Array.isArray(data.ambulances) ? data.ambulances : []);
      setResponders(Array.isArray(data.responders) ? data.responders : []);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch nearby emergency responders');
    } finally {
      setLoadingNearby(false);
    }
  }, []);

  const refreshHighAccuracyGps = useCallback(() => {
    if (typeof window === 'undefined' || !('geolocation' in navigator)) {
      setGpsStatusLabel(`Geolocation unavailable · Using ${selectedServiceArea.label}`);
      return;
    }
    setGpsStatusLabel('Acquiring high-accuracy GPS fix...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        const acc = Number.isFinite(pos.coords.accuracy) ? Math.round(pos.coords.accuracy) : null;
        setLat(nextLat);
        setLng(nextLng);
        setGpsAccuracyMeters(acc);
        setLocationSource('browser_gps');
        setGpsStatusLabel(
          acc ? `Live GPS locked (±${acc}m)` : 'Live GPS coordinates locked'
        );
        fetchNearbyResponders(nextLat, nextLng);
      },
      () => {
        setGpsStatusLabel(`Using ${selectedServiceArea.label} coordinates`);
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 30000 }
    );
  }, [fetchNearbyResponders, selectedServiceArea.label]);

  useEffect(() => {
    fetchNearbyResponders(initialLat, initialLng);
    if (!isManualLocationOverride) {
      refreshHighAccuracyGps();
    }
  }, [fetchNearbyResponders, initialLat, initialLng, isManualLocationOverride, refreshHighAccuracyGps]);

  const handleDispatch = async (mode: 'ambulance_dispatch' | 'nearby_responders') => {
    setDispatchingMode(mode);
    setErrorMsg(null);
    try {
      const token = firebaseUser ? await firebaseUser.getIdToken() : idToken;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch('/api/v1/emergency/dispatch', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          dispatchMode: mode,
          emergencyCategory,
          serviceArea: selectedServiceArea.label,
          lat,
          lng,
          gpsAccuracyMeters,
          locationSource,
          callerPhone: callerPhone.trim(),
          notes: notes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to trigger emergency dispatch');
      setDispatchedRecord(data.dispatch as EmergencyDispatchRecord);
      if (firebaseUser) {
        refreshWorkspace().catch(() => {});
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to trigger emergency dispatch');
    } finally {
      setDispatchingMode(null);
    }
  };

  const nearestAmbulance = ambulances[0] ?? null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="emergency-sos-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-red-200 bg-white">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-red-200 bg-red-700 px-6 py-4 text-white">
          <div className="flex items-center gap-3">
            <ShieldAlert className="h-5 w-5 shrink-0" />
            <div>
              <div className="font-mono text-[11px] font-medium text-red-100">
                EMERGENCY DISPATCH COMMAND · {selectedServiceArea.label}
              </div>
              <h2 id="emergency-sos-title" className="font-display text-lg font-bold tracking-tight">
                Instant Ambulance & Nearby Responder SOS
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Emergency SOS dialog"
            className="rounded-lg border border-red-500 bg-red-800/70 p-1.5 text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-xs">
          {/* Geo-Location Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                <MapPin className="h-3.5 w-3.5 text-red-700 shrink-0" />
                <span>Active Emergency Location: {selectedServiceArea.label}</span>
              </div>
              <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                GPS ({lat.toFixed(5)}, {lng.toFixed(5)}) · {gpsStatusLabel}
              </div>
            </div>
            <button
              type="button"
              onClick={refreshHighAccuracyGps}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <LocateFixed className="h-3.5 w-3.5 text-teal-700" />
              Lock Live GPS
            </button>
          </div>

          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-red-900">
              {errorMsg}
            </div>
          )}

          {/* Confirmation State after Dispatch */}
          {dispatchedRecord ? (
            <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-700 shrink-0" />
                  <div>
                    <div className="font-mono text-[11px] font-semibold text-emerald-900 tabular-nums">
                      DISPATCH CONFIRMED · {dispatchedRecord.dispatchCode}
                    </div>
                    <h3 className="mt-0.5 text-base font-bold text-slate-900">
                      {dispatchedRecord.dispatchMode === 'ambulance_dispatch'
                        ? `Ambulance Dispatch Activated — ${dispatchedRecord.assignedProviderName}`
                        : `Nearby Responders Alerted (${dispatchedRecord.notifiedResponders.length} units notified)`}
                    </h3>
                    <div className="mt-1 text-slate-700 tabular-nums">
                      ETA ~{dispatchedRecord.estimatedEtaMinutes ?? 8} mins · Distance{' '}
                      {dispatchedRecord.nearestDistanceKm ?? 0} km · GPS (
                      {dispatchedRecord.lat.toFixed(4)}, {dispatchedRecord.lng.toFixed(4)})
                      {dispatchedRecord.callerPhone
                        ? ` · Callback: ${maskMobileNumber(dispatchedRecord.callerPhone)}`
                        : ''}
                    </div>
                  </div>
                </div>
                <span className="font-mono text-[11px] font-bold text-emerald-800">
                  {dispatchedRecord.status.toUpperCase()}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 border-t border-emerald-200 pt-3">
                <a
                  href="tel:108"
                  className="inline-flex items-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap shrink-0"
                >
                  <PhoneCall className="h-3.5 w-3.5" />
                  Call 108 Ambulance Now
                </a>
                <a
                  href="tel:112"
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <PhoneCall className="h-3.5 w-3.5 text-red-700" />
                  Call 112 National Helpline
                </a>
              </div>

              {dispatchedRecord.notifiedResponders.length > 0 && (
                <div className="border-t border-emerald-200 pt-3">
                  <div className="font-semibold text-slate-900">
                    Notified Emergency Units & Control Room
                  </div>
                  <div className="mt-2 divide-y divide-emerald-100 rounded-lg border border-emerald-200 bg-white px-3">
                    {dispatchedRecord.notifiedResponders.map((resp) => (
                      <div
                        key={resp.code}
                        className="flex items-center justify-between gap-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-semibold text-slate-900">{resp.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {resp.code} · {resp.responderType.replace(/_/g, ' ')} · {resp.locality}
                          </div>
                        </div>
                        <div className="text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap shrink-0">
                          {resp.distanceKm} km · ~{resp.etaMinutes} min ETA
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Instant Dispatch Controls */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={dispatchingMode !== null}
                  onClick={() => handleDispatch('ambulance_dispatch')}
                  className="flex flex-col items-start justify-between gap-2 rounded-xl border border-red-700 bg-red-700 p-4 text-left text-white hover:bg-red-800 disabled:opacity-60"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-bold whitespace-nowrap">
                      <Ambulance className="h-4 w-4 shrink-0" />
                      {dispatchingMode === 'ambulance_dispatch'
                        ? 'Dispatching Ambulance...'
                        : 'Trigger Ambulance Dispatch'}
                    </span>
                    <span className="font-mono text-[11px] text-red-100 tabular-nums whitespace-nowrap">
                      {nearestAmbulance ? `~${nearestAmbulance.etaMinutes}m ETA` : '108 ALS'}
                    </span>
                  </div>
                  <p className="text-[11px] text-red-100">
                    {nearestAmbulance
                      ? `Assigns ${nearestAmbulance.name} (${nearestAmbulance.distanceKm} km away) & alerts Control Room.`
                      : 'Dispatches nearest ALS Ambulance partner & Control Room coordination.'}
                  </p>
                </button>

                <button
                  type="button"
                  disabled={dispatchingMode !== null}
                  onClick={() => handleDispatch('nearby_responders')}
                  className="flex flex-col items-start justify-between gap-2 rounded-xl border border-slate-300 bg-slate-900 p-4 text-left text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-bold whitespace-nowrap">
                      <Radio className="h-4 w-4 shrink-0" />
                      {dispatchingMode === 'nearby_responders'
                        ? 'Notifying Responders...'
                        : 'Notify Nearby Responders'}
                    </span>
                    <span className="font-mono text-[11px] text-slate-300 tabular-nums whitespace-nowrap">
                      {responders.length} nearby
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    Broadcasts your live GPS coordinates to nearby verified nurses, doctors, hospitals, and ops.
                  </p>
                </button>
              </div>

              {/* Optional Emergency Context */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block font-semibold text-slate-800">Emergency Type</label>
                  <select
                    value={emergencyCategory}
                    onChange={(e) => setEmergencyCategory(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                  >
                    {EMERGENCY_CATEGORIES.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-800">
                    Callback Mobile (Optional)
                  </label>
                  <input
                    type="tel"
                    placeholder="+91 98450 00000"
                    value={callerPhone}
                    onChange={(e) => setCallerPhone(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-800">
                    Landmark / Condition (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., Floor 2, chest pain, SpO2 low"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-900"
                  />
                </div>
              </div>
            </>
          )}

          {/* Geo-Matched Nearby Responders Table */}
          <div className="rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Nearest Geo-Matched Emergency Units
                </h3>
                <p className="text-[11px] text-slate-500">
                  Ranked by live Haversine distance from ({lat.toFixed(4)}, {lng.toFixed(4)})
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href="tel:108"
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-red-800 hover:bg-red-100 whitespace-nowrap shrink-0"
                >
                  <PhoneCall className="h-3 w-3" />
                  108 Ambulance
                </a>
                <a
                  href="tel:112"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-[11px] font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <PhoneCall className="h-3 w-3" />
                  112 Helpline
                </a>
              </div>
            </div>

            {loadingNearby ? (
              <div className="px-4 py-6 text-center text-slate-500">
                Scanning nearby ambulances, hospitals, and verified clinical responders...
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {[...ambulances.slice(0, 2), ...responders.slice(0, 4)].map((unit) => (
                  <div
                    key={unit.code}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-semibold text-slate-900">
                        <span className="truncate">{unit.name}</span>
                        <span className="font-mono text-[11px] font-normal text-slate-500">
                          {unit.code}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {unit.responderType === 'ambulance'
                          ? 'ALS Ambulance Partner'
                          : unit.responderType.replace(/_/g, ' ')}{' '}
                        · {unit.locality} · {unit.specialtyOrQualification}
                      </div>
                    </div>
                    <div className="text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap shrink-0">
                      <div className="font-semibold text-slate-900">
                        {unit.distanceKm} km · ~{unit.etaMinutes} min
                      </div>
                      <div className="text-emerald-700">
                        {unit.availabilityStatus === 'ready_dispatch'
                          ? 'Ready for Dispatch'
                          : unit.availabilityStatus === 'on_duty'
                            ? 'On-Duty Nearby'
                            : 'Active Hub'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
