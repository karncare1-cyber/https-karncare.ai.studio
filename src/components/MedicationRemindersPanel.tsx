import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  BellRing,
  Camera,
  CheckCircle2,
  Clock,
  Package,
  PackagePlus,
  Pause,
  Pill,
  Play,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { MedicationReminderRecord } from '../types/karncare.ts';
import {
  computeRefillForecast,
  formatTime24To12,
  getNextReminderOccurrence,
  safeMedicinePhotoSrc,
  triggerMedicationBrowserNotification,
  triggerRefillBrowserNotification,
  wasTakenToday,
} from '../utils/medication-reminders.ts';
import { MedicineBoxCameraModal } from './MedicineBoxCameraModal.tsx';

const FREQUENCY_PRESETS = [
  { id: 'once_daily', label: 'Once Daily', times: ['08:00'] },
  { id: 'twice_daily', label: 'Twice Daily', times: ['08:00', '20:00'] },
  { id: 'thrice_daily', label: 'Three Times', times: ['08:00', '14:00', '21:00'] },
] as const;

export const MedicationRemindersPanel: React.FC = () => {
  const { workspace, apiFetch, refreshWorkspace } = useAuth();

  const reminders = workspace?.medicationReminders || [];
  const prescriptions = useMemo(
    () => (workspace?.medicalRecords || []).filter((r) => r.recordType === 'prescription'),
    [workspace?.medicalRecords]
  );
  const patients = workspace?.patients || [];

  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );

  // Filter & search
  const [filterMode, setFilterMode] = useState<
    'all' | 'active' | 'refill_due' | 'paused' | 'rx_linked'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Create form state
  const [medicalRecordId, setMedicalRecordId] = useState<string>(() => prescriptions[0]?.id || '');
  const [patientId, setPatientId] = useState<string>('');
  const [medicationName, setMedicationName] = useState('');
  const [dosageInstructions, setDosageInstructions] = useState('');
  const [frequencyLabel, setFrequencyLabel] = useState<
    'once_daily' | 'twice_daily' | 'thrice_daily' | 'custom_daily'
  >('twice_daily');
  const [reminderTimes, setReminderTimes] = useState<string[]>(['08:00', '20:00']);
  const [stockUnitsInput, setStockUnitsInput] = useState<string>('30');
  const [unitsPerDoseInput, setUnitsPerDoseInput] = useState<string>('1');
  const [packSizeInput, setPackSizeInput] = useState<string>('30');
  const [refillAlertDaysInput, setRefillAlertDaysInput] = useState<string>('3');
  const [capturedPhotoUri, setCapturedPhotoUri] = useState<string>('');

  // Inline refill editor state (per card)
  const [editingRefillId, setEditingRefillId] = useState<string | null>(null);
  const [editStockUnits, setEditStockUnits] = useState<string>('');
  const [editUnitsPerDose, setEditUnitsPerDose] = useState<string>('1');
  const [editPackSize, setEditPackSize] = useState<string>('30');
  const [editAlertDays, setEditAlertDays] = useState<string>('3');

  // Modals & action loading
  const [cameraModalTarget, setCameraModalTarget] = useState<
    { mode: 'new' } | { mode: 'existing'; reminder: MedicationReminderRecord } | null
  >(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<{ src: string; title: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyReminderId, setBusyReminderId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const prescriptionById = useMemo(() => {
    const map = new Map<string, (typeof prescriptions)[number]>();
    for (const rx of prescriptions) {
      map.set(rx.id, rx);
    }
    return map;
  }, [prescriptions]);

  const patientNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of patients) {
      map.set(p.id, p.patientName);
    }
    return map;
  }, [patients]);

  const selectedRx = medicalRecordId ? prescriptionById.get(medicalRecordId) : undefined;

  const activeReminders = useMemo(() => reminders.filter((r) => r.isActive), [reminders]);
  const remindersWithPhotos = useMemo(
    () => reminders.filter((r) => Boolean(safeMedicinePhotoSrc(r.boxPhotoUri))),
    [reminders]
  );

  const forecastById = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeRefillForecast>>();
    for (const rem of reminders) {
      map.set(rem.id, computeRefillForecast(rem));
    }
    return map;
  }, [reminders]);

  const trackedSuppliesCount = useMemo(
    () => reminders.filter((r) => forecastById.get(r.id)?.isTracked).length,
    [reminders, forecastById]
  );

  const refillAlerts = useMemo(() => {
    return reminders
      .filter((r) => {
        if (!r.isActive) return false;
        const fc = forecastById.get(r.id);
        return fc?.status === 'refill_due' || fc?.status === 'exhausted';
      })
      .sort((a, b) => {
        const da = forecastById.get(a.id)?.daysRemaining ?? 999;
        const dbVal = forecastById.get(b.id)?.daysRemaining ?? 999;
        return da - dbVal;
      });
  }, [reminders, forecastById]);

  const earliestTrackedRunout = useMemo(() => {
    let best: { medName: string; dateLabel: string; daysRemaining: number } | null = null;
    for (const rem of activeReminders) {
      const fc = forecastById.get(rem.id);
      if (!fc?.isTracked || fc.daysRemaining === null || !fc.runoutDateLabel) continue;
      if (!best || fc.daysRemaining < best.daysRemaining) {
        best = {
          medName: rem.medicationName,
          dateLabel: fc.runoutDateLabel,
          daysRemaining: fc.daysRemaining,
        };
      }
    }
    return best;
  }, [activeReminders, forecastById]);

  const formRefillPreview = useMemo(() => {
    const parsedStock =
      stockUnitsInput.trim() !== '' && Number.isFinite(Number(stockUnitsInput))
        ? Number(stockUnitsInput)
        : null;
    const parsedPack =
      packSizeInput.trim() !== '' && Number.isFinite(Number(packSizeInput))
        ? Number(packSizeInput)
        : parsedStock;
    const parsedDose =
      unitsPerDoseInput.trim() !== '' && Number.isFinite(Number(unitsPerDoseInput))
        ? Number(unitsPerDoseInput)
        : 1;
    const parsedLead =
      refillAlertDaysInput.trim() !== '' && Number.isFinite(Number(refillAlertDaysInput))
        ? Number(refillAlertDaysInput)
        : 3;

    return computeRefillForecast({
      stockUnitsRemaining: parsedStock,
      packSizeUnits: parsedPack,
      unitsPerDose: parsedDose,
      reminderTimes,
      refillAlertDaysBefore: parsedLead,
    });
  }, [stockUnitsInput, packSizeInput, unitsPerDoseInput, refillAlertDaysInput, reminderTimes]);

  const nextOverallAlert = useMemo(() => {
    let best: {
      medName: string;
      label12: string;
      countdownText: string;
      minutesAway: number;
    } | null = null;
    for (const rem of activeReminders) {
      const next = getNextReminderOccurrence(rem.reminderTimes);
      if (!next) continue;
      if (!best || next.minutesAway < best.minutesAway) {
        best = {
          medName: rem.medicationName,
          label12: next.label12,
          countdownText: next.countdownText,
          minutesAway: next.minutesAway,
        };
      }
    }
    return best;
  }, [activeReminders]);

  const filteredReminders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reminders.filter((rem) => {
      if (filterMode === 'active' && !rem.isActive) return false;
      if (filterMode === 'paused' && rem.isActive) return false;
      if (filterMode === 'rx_linked' && !rem.medicalRecordId) return false;
      if (filterMode === 'refill_due') {
        const fc = forecastById.get(rem.id);
        if (fc?.status !== 'refill_due' && fc?.status !== 'exhausted') return false;
      }
      if (!q) return true;
      const rx = rem.medicalRecordId ? prescriptionById.get(rem.medicalRecordId) : undefined;
      const patName = rem.patientId ? patientNameById.get(rem.patientId) || '' : '';
      return (
        rem.medicationName.toLowerCase().includes(q) ||
        rem.dosageInstructions.toLowerCase().includes(q) ||
        rem.reminderCode.toLowerCase().includes(q) ||
        (rx?.title || '').toLowerCase().includes(q) ||
        (rx?.issuerName || '').toLowerCase().includes(q) ||
        patName.toLowerCase().includes(q)
      );
    });
  }, [reminders, filterMode, searchQuery, prescriptionById, patientNameById, forecastById]);

  const handleRequestBrowserPermission = async (): Promise<NotificationPermission | 'unsupported'> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPermission('unsupported');
      setErrMsg('This browser does not support native desktop notifications.');
      return 'unsupported';
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
      if (result === 'granted') {
        setErrMsg(null);
        setStatusMsg('Native browser medication notifications enabled.');
      } else if (result === 'denied') {
        setErrMsg(
          'Browser notifications are blocked. Allow notifications in your browser site settings to receive daily alerts.'
        );
      }
      return result;
    } catch {
      setErrMsg('Unable to request browser notification permission.');
      return notifPermission;
    }
  };

  const applyFrequencyPreset = (presetId: 'once_daily' | 'twice_daily' | 'thrice_daily') => {
    const found = FREQUENCY_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setFrequencyLabel(found.id);
    setReminderTimes([...found.times]);
  };

  const handleTimeChange = (idx: number, value: string) => {
    setFrequencyLabel('custom_daily');
    setReminderTimes((prev) => prev.map((t, i) => (i === idx ? value : t)));
  };

  const handleAddTimeSlot = () => {
    if (reminderTimes.length >= 6) return;
    setFrequencyLabel('custom_daily');
    setReminderTimes((prev) => [...prev, '13:00']);
  };

  const handleRemoveTimeSlot = (idx: number) => {
    if (reminderTimes.length <= 1) return;
    setFrequencyLabel('custom_daily');
    setReminderTimes((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleCreateReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrMsg(null);
    setStatusMsg(null);

    try {
      const res = await apiFetch('/api/v1/medication-reminders', {
        method: 'POST',
        body: JSON.stringify({
          medicationName,
          dosageInstructions,
          reminderTimes,
          frequencyLabel,
          medicalRecordId: medicalRecordId || null,
          patientId: patientId || selectedRx?.patientId || null,
          boxPhotoDataUrl: capturedPhotoUri || null,
          stockUnitsRemaining: stockUnitsInput.trim() === '' ? null : Number(stockUnitsInput),
          packSizeUnits: packSizeInput.trim() === '' ? null : Number(packSizeInput),
          unitsPerDose: unitsPerDoseInput.trim() === '' ? 1 : Number(unitsPerDoseInput),
          refillAlertDaysBefore:
            refillAlertDaysInput.trim() === '' ? 3 : Number(refillAlertDaysInput),
        }),
      });
      await refreshWorkspace();
      setMedicationName('');
      setDosageInstructions('');
      setStockUnitsInput('30');
      setUnitsPerDoseInput('1');
      setPackSizeInput('30');
      setRefillAlertDaysInput('3');
      setCapturedPhotoUri('');
      setStatusMsg(
        `Daily medication alert ${res?.reminder?.reminderCode || ''} scheduled (${res?.reminder?.reminderTimes?.map(formatTime24To12).join(', ') || ''}).`
      );
      if (notifPermission === 'default') {
        void handleRequestBrowserPermission();
      }
    } catch (error: unknown) {
      setErrMsg(error instanceof Error ? error.message : 'Unable to save medication reminder.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCameraCaptured = async (jpegDataUrl: string) => {
    const target = cameraModalTarget;
    setCameraModalTarget(null);
    if (!target) return;

    if (target.mode === 'new') {
      setCapturedPhotoUri(jpegDataUrl);
      setStatusMsg('Medicine box photo captured and attached. Save the reminder to store it.');
      return;
    }

    setBusyReminderId(target.reminder.id);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/v1/medication-reminders/${target.reminder.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ boxPhotoDataUrl: jpegDataUrl }),
      });
      await refreshWorkspace();
      setStatusMsg(`Medicine box photo saved for ${target.reminder.medicationName}.`);
    } catch (error: unknown) {
      setErrMsg(error instanceof Error ? error.message : 'Failed to save medicine box photo.');
    } finally {
      setBusyReminderId(null);
    }
  };

  const handleToggleActive = async (rem: MedicationReminderRecord) => {
    setBusyReminderId(rem.id);
    setErrMsg(null);
    try {
      await apiFetch(`/api/v1/medication-reminders/${rem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !rem.isActive }),
      });
      await refreshWorkspace();
      setStatusMsg(
        `${rem.medicationName} alerts ${rem.isActive ? 'paused' : 'resumed'}.`
      );
    } catch (error: unknown) {
      setErrMsg(error instanceof Error ? error.message : 'Failed to toggle reminder.');
    } finally {
      setBusyReminderId(null);
    }
  };

  const handleMarkTaken = async (rem: MedicationReminderRecord) => {
    setBusyReminderId(rem.id);
    setErrMsg(null);
    try {
      await apiFetch(`/api/v1/medication-reminders/${rem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ markTaken: true }),
      });
      await refreshWorkspace();
      setStatusMsg(`Marked ${rem.medicationName} as taken today.`);
    } catch (error: unknown) {
      setErrMsg(error instanceof Error ? error.message : 'Failed to mark medication taken.');
    } finally {
      setBusyReminderId(null);
    }
  };

  const handleDeleteReminder = async (rem: MedicationReminderRecord) => {
    setBusyReminderId(rem.id);
    setErrMsg(null);
    try {
      await apiFetch(`/api/v1/medication-reminders/${rem.id}`, {
        method: 'DELETE',
      });
      await refreshWorkspace();
      setStatusMsg(`Removed medication reminder ${rem.reminderCode}.`);
    } catch (error: unknown) {
      setErrMsg(error instanceof Error ? error.message : 'Failed to remove medication reminder.');
    } finally {
      setBusyReminderId(null);
    }
  };

  const handleTestNativeNotification = async (rem: MedicationReminderRecord) => {
    setErrMsg(null);
    let permission = notifPermission;
    if (permission === 'default') {
      permission = await handleRequestBrowserPermission();
    }
    if (permission !== 'granted') {
      setErrMsg(
        permission === 'denied'
          ? 'Browser notifications are blocked in site settings. Enable notifications to preview native alerts.'
          : 'Native browser notifications are unsupported in this environment.'
      );
      return;
    }

    const rx = rem.medicalRecordId ? prescriptionById.get(rem.medicalRecordId) : undefined;
    const patName = rem.patientId ? patientNameById.get(rem.patientId) ?? null : null;
    const nextSlot = getNextReminderOccurrence(rem.reminderTimes)?.time24 || rem.reminderTimes[0] || '08:00';
    const sent = triggerMedicationBrowserNotification({
      reminder: rem,
      scheduledTime24: nextSlot,
      prescriptionTitle: rx?.title ?? null,
      patientName: patName,
      isTest: true,
    });
    if (sent) {
      setStatusMsg(`Dispatched native browser notification for ${rem.medicationName}.`);
    } else {
      setErrMsg('Unable to dispatch browser notification.');
    }
  };

  const handleTestRefillNotification = async (rem: MedicationReminderRecord) => {
    setErrMsg(null);
    let permission = notifPermission;
    if (permission === 'default') {
      permission = await handleRequestBrowserPermission();
    }
    if (permission !== 'granted') {
      setErrMsg(
        permission === 'denied'
          ? 'Browser notifications are blocked in site settings. Enable notifications to preview refill alerts.'
          : 'Native browser notifications are unsupported in this environment.'
      );
      return;
    }

    const forecast = forecastById.get(rem.id) ?? computeRefillForecast(rem);
    const rx = rem.medicalRecordId ? prescriptionById.get(rem.medicalRecordId) : undefined;
    const patName = rem.patientId ? patientNameById.get(rem.patientId) ?? null : null;
    const sent = triggerRefillBrowserNotification({
      reminder: rem,
      forecast,
      prescriptionTitle: rx?.title ?? null,
      patientName: patName,
      isTest: true,
    });
    if (sent) {
      setStatusMsg(`Dispatched native refill alert for ${rem.medicationName}.`);
    } else {
      setErrMsg('Add a current unit count to this medication before testing a refill alert.');
    }
  };

  const openRefillEditor = (rem: MedicationReminderRecord) => {
    if (editingRefillId === rem.id) {
      setEditingRefillId(null);
      return;
    }
    const fc = forecastById.get(rem.id);
    setEditingRefillId(rem.id);
    setEditStockUnits(
      fc?.isTracked ? String(fc.estimatedUnitsRemaining) : String(rem.packSizeUnits || 30)
    );
    setEditUnitsPerDose(String(rem.unitsPerDose || 1));
    setEditPackSize(String(rem.packSizeUnits || 30));
    setEditAlertDays(String(rem.refillAlertDaysBefore || 3));
  };

  const handleQuickAddPackRefill = async (rem: MedicationReminderRecord) => {
    const packAmount = rem.packSizeUnits && rem.packSizeUnits >= 1 ? rem.packSizeUnits : 30;
    setBusyReminderId(rem.id);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/v1/medication-reminders/${rem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          addRefillUnits: packAmount,
          packSizeUnits: packAmount,
        }),
      });
      await refreshWorkspace();
      setEditingRefillId(null);
      setStatusMsg(`Added +${packAmount} units to ${rem.medicationName} supply.`);
    } catch (error: unknown) {
      setErrMsg(error instanceof Error ? error.message : 'Failed to log medication refill.');
    } finally {
      setBusyReminderId(null);
    }
  };

  const handleSaveRefillSettings = async (rem: MedicationReminderRecord) => {
    setBusyReminderId(rem.id);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/v1/medication-reminders/${rem.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          stockUnitsRemaining: editStockUnits.trim() === '' ? null : Number(editStockUnits),
          unitsPerDose: editUnitsPerDose.trim() === '' ? 1 : Number(editUnitsPerDose),
          packSizeUnits: editPackSize.trim() === '' ? null : Number(editPackSize),
          refillAlertDaysBefore: editAlertDays.trim() === '' ? 3 : Number(editAlertDays),
        }),
      });
      await refreshWorkspace();
      setEditingRefillId(null);
      setStatusMsg(`Updated refill supply tracker for ${rem.medicationName}.`);
    } catch (error: unknown) {
      setErrMsg(error instanceof Error ? error.message : 'Failed to save refill settings.');
    } finally {
      setBusyReminderId(null);
    }
  };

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

      {/* 3-Day Advance Refill Tracker Alert Banner */}
      {refillAlerts.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" />
              <div>
                <div className="text-sm font-semibold text-amber-950">
                  Medication Refill Alert · {refillAlerts.length}{' '}
                  {refillAlerts.length === 1 ? 'supply needs' : 'supplies need'} restocking within 3 days
                </div>
                <p className="mt-0.5 text-xs text-amber-900">
                  Based on daily dose frequency, these prescriptions are running low or exhausted. Log a refill after restocking.
                </p>
              </div>
            </div>
            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={() => void handleRequestBrowserPermission()}
                className="rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-950 whitespace-nowrap shrink-0"
              >
                Enable Browser Alerts
              </button>
            )}
          </div>

          <div className="mt-3 divide-y divide-amber-200/80 border-t border-amber-200">
            {refillAlerts.map((rem) => {
              const fc = forecastById.get(rem.id);
              if (!fc) return null;
              const isBusy = busyReminderId === rem.id;
              const packUnits = rem.packSizeUnits && rem.packSizeUnits >= 1 ? rem.packSizeUnits : 30;
              return (
                <div
                  key={rem.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5 last:pb-0"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-mono font-bold uppercase ${
                          fc.status === 'exhausted' ? 'text-red-800' : 'text-amber-900'
                        }`}
                      >
                        {fc.status === 'exhausted' ? 'Out of Stock' : 'Refill Due Soon'}
                      </span>
                      <span className="text-amber-400">·</span>
                      <span className="font-semibold text-slate-900">{rem.medicationName}</span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] tabular-nums text-amber-950">
                      {fc.estimatedUnitsRemaining} units remaining · {fc.dailyUnits}/day ·{' '}
                      {fc.status === 'exhausted'
                        ? 'Supply exhausted'
                        : `Runs out ${fc.runoutDateLabel} (${fc.daysRemainingLabel})`}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleTestRefillNotification(rem)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-400 bg-white px-2.5 py-1.5 text-[11px] font-medium text-amber-950 hover:bg-amber-100/60 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <BellRing className="h-3.5 w-3.5" />
                      Notify Now
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickAddPackRefill(rem)}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <PackagePlus className="h-3.5 w-3.5" />
                      Log Refill (+{packUnits})
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Top Metrics Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Active Daily Schedules</span>
            <Clock className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {activeReminders.length}
            </span>
            <span className="font-mono text-xs font-semibold tabular-nums text-teal-800">
              {nextOverallAlert
                ? `Next ${nextOverallAlert.label12} (${nextOverallAlert.countdownText})`
                : 'No active schedules'}
            </span>
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-500">
            {nextOverallAlert
              ? `Upcoming dose: ${nextOverallAlert.medName}`
              : 'Schedule a daily medication reminder on the left'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Refill Tracker</span>
            <Package
              className={`h-4 w-4 ${refillAlerts.length > 0 ? 'text-amber-700' : 'text-teal-700'}`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span
              className={`font-mono text-2xl font-bold tabular-nums ${
                refillAlerts.length > 0 ? 'text-amber-800' : 'text-slate-900'
              }`}
            >
              {refillAlerts.length}
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-600">
              {trackedSuppliesCount} tracked supplies
            </span>
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-500">
            {earliestTrackedRunout
              ? `Earliest runout: ${earliestTrackedRunout.dateLabel} · ${earliestTrackedRunout.medName}`
              : 'Track tablet counts for 3-day refill alerts'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Native Browser Alerts</span>
            {notifPermission === 'granted' ? (
              <BellRing className="h-4 w-4 text-emerald-700" />
            ) : (
              <BellOff className="h-4 w-4 text-amber-700" />
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <span
              className={`font-mono text-sm font-bold uppercase ${
                notifPermission === 'granted'
                  ? 'text-emerald-700'
                  : notifPermission === 'denied'
                    ? 'text-red-700'
                    : 'text-amber-800'
              }`}
            >
              {notifPermission === 'granted'
                ? 'Active & Ready'
                : notifPermission === 'denied'
                  ? 'Blocked in Browser'
                  : notifPermission === 'unsupported'
                    ? 'Unsupported'
                    : 'Permission Needed'}
            </span>
            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={() => void handleRequestBrowserPermission()}
                className="rounded-lg bg-teal-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-teal-800 whitespace-nowrap shrink-0"
              >
                Enable Alerts
              </button>
            )}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Fires dose alerts & 3-day advance refill warnings
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Rx Links & Box Photos</span>
            <Camera className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {remindersWithPhotos.length}/{reminders.length}
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-600">
              {prescriptions.length} current {prescriptions.length === 1 ? 'Rx' : 'Rx records'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Physical medicine box photos stored for quick visual identification
          </div>
        </div>
      </div>

      {/* Split Workspace: Schedule Form + Visual Daily Schedule */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Schedule Daily Medication Alert + Camera Capture */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Bell className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Schedule Daily Medication Alert
            </h2>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Link a dose schedule to your uploaded prescriptions, choose daily alert times, and snap a photo of the physical medicine box.
          </p>

          <form onSubmit={handleCreateReminder} className="mt-4 space-y-3.5 text-xs">
            <div>
              <label className="mb-1 block font-medium text-slate-700">
                Link to Current Prescription
              </label>
              <select
                value={medicalRecordId}
                onChange={(e) => setMedicalRecordId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              >
                <option value="">Manual / No Prescription Link</option>
                {prescriptions.map((rx) => (
                  <option key={rx.id} value={rx.id}>
                    {rx.recordDate} · {rx.title} ({rx.issuerName})
                  </option>
                ))}
              </select>
              {selectedRx && (
                <div className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  <div className="font-mono font-semibold text-slate-800">
                    {selectedRx.recordCode} · {selectedRx.issuerName}
                  </div>
                  {selectedRx.clinicalNotes && (
                    <div className="mt-0.5 leading-relaxed">{selectedRx.clinicalNotes}</div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-700">
                  Medication Name & Strength
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={160}
                  value={medicationName}
                  onChange={(e) => setMedicationName(e.target.value)}
                  placeholder="e.g. Atorvastatin 10mg / Glycomet-SR 500"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-700">
                  Dosage & Meal Instructions
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={dosageInstructions}
                  onChange={(e) => setDosageInstructions(e.target.value)}
                  placeholder="e.g. 1 tablet after dinner with water"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-700">Patient Profile</label>
                <select
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  <option value="">
                    {selectedRx?.patientId && patientNameById.get(selectedRx.patientId)
                      ? `From Prescription (${patientNameById.get(selectedRx.patientId)})`
                      : 'Account Holder / Self'}
                  </option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.patientName} ({p.age}y)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Daily Frequency & Time Slots */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="font-medium text-slate-700">Daily Notification Times</label>
                <button
                  type="button"
                  disabled={reminderTimes.length >= 6}
                  onClick={handleAddTimeSlot}
                  className="inline-flex items-center gap-1 font-medium text-teal-800 hover:underline disabled:opacity-40 whitespace-nowrap"
                >
                  <Plus className="h-3 w-3" />
                  Add Time
                </button>
              </div>

              <div className="mb-2 grid grid-cols-3 gap-1.5">
                {FREQUENCY_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyFrequencyPreset(preset.id)}
                    className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      frequencyLabel === preset.id
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-2">
                {reminderTimes.map((timeVal, idx) => (
                  <div key={idx} className="flex items-center gap-1">
                    <input
                      type="time"
                      required
                      value={timeVal}
                      onChange={(e) => handleTimeChange(idx, e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900"
                    />
                    {reminderTimes.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleRemoveTimeSlot(idx)}
                        aria-label="Remove alert time"
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Refill Tracker Supply & Runout Forecast */}
            <div className="border-t border-slate-100 pt-3">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="font-medium text-slate-700">
                  Refill Tracker (Supply & Alert Lead Time)
                </label>
                <span className="font-mono text-[11px] tabular-nums text-slate-500">
                  {formRefillPreview.dailyUnits} units/day
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-600">
                    Current Supply (Units)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    step="0.5"
                    value={stockUnitsInput}
                    onChange={(e) => setStockUnitsInput(e.target.value)}
                    placeholder="e.g. 30"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-600">
                    Units per Dose
                  </label>
                  <input
                    type="number"
                    min={0.25}
                    max={100}
                    step="0.25"
                    value={unitsPerDoseInput}
                    onChange={(e) => setUnitsPerDoseInput(e.target.value)}
                    placeholder="1"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-600">
                    Pack Size (1-Click Refill)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    step="1"
                    value={packSizeInput}
                    onChange={(e) => setPackSizeInput(e.target.value)}
                    placeholder="30"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-600">
                    Alert Before Runout (Days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    step="1"
                    value={refillAlertDaysInput}
                    onChange={(e) => setRefillAlertDaysInput(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums text-slate-900"
                  />
                </div>
              </div>

              <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                {formRefillPreview.isTracked ? (
                  <span className="font-mono tabular-nums">
                    {formRefillPreview.status === 'exhausted'
                      ? '0 units left · Immediate refill required'
                      : `Runs out ${formRefillPreview.runoutDateLabel} (${formRefillPreview.daysRemainingLabel}) · Refill alert triggers ${formRefillPreview.alertDateLabel} (${formRefillPreview.alertThresholdDays}d before)`}
                  </span>
                ) : (
                  <span>
                    Optional: enter current tablet/unit count to calculate runout date and trigger a 3-day advance refill alert.
                  </span>
                )}
              </div>
            </div>

            {/* Physical Medicine Box Photo via Camera */}
            <div>
              <label className="mb-1.5 block font-medium text-slate-700">
                Medicine Box Photo (Visual Identification)
              </label>
              {(() => {
                const safePreview = safeMedicinePhotoSrc(capturedPhotoUri);
                if (safePreview) {
                  return (
                    <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <img
                        src={safePreview}
                        alt={medicationName || 'Medicine box preview'}
                        className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 object-cover bg-white"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-900">Box Photo Ready</div>
                        <div className="text-[11px] text-slate-500">
                          Stored image URI attached for visual confirmation & alerts
                        </div>
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setCameraModalTarget({ mode: 'new' })}
                            className="font-medium text-teal-800 hover:underline"
                          >
                            Retake Photo
                          </button>
                          <button
                            type="button"
                            onClick={() => setCapturedPhotoUri('')}
                            className="font-medium text-slate-600 hover:text-red-700"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <button
                    type="button"
                    onClick={() => setCameraModalTarget({ mode: 'new' })}
                    className="flex w-full items-center justify-between gap-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3.5 py-3 text-left hover:border-teal-700 hover:bg-teal-50/40"
                  >
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-teal-700">
                        <Camera className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="font-semibold text-slate-900">
                          Take Medicine Box Photo with Camera
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Captures box front/label so patients & caregivers match the right medicine
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 font-semibold text-teal-800">Open Camera</span>
                  </button>
                );
              })()}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              <BellRing className="h-3.5 w-3.5" />
              {submitting ? 'Saving Medication Reminder...' : 'Save Daily Medication Alert'}
            </button>
          </form>
        </div>

        {/* Right: Scheduled Medication Reminders & Box Photos */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <Pill className="h-4 w-4 text-teal-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  Scheduled Daily Medications & Box Photos
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                Inspect your prescription-linked daily alert times, confirm medicine boxes visually, and trigger test browser notifications.
              </p>
            </div>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              {reminders.length} {reminders.length === 1 ? 'schedule' : 'schedules'}
            </span>
          </div>

          {/* Filter & Search Toolbar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  { id: 'all', label: `All (${reminders.length})` },
                  { id: 'active', label: `Active (${activeReminders.length})` },
                  { id: 'refill_due', label: `Refill Due (${refillAlerts.length})` },
                  {
                    id: 'paused',
                    label: `Paused (${reminders.length - activeReminders.length})`,
                  },
                  {
                    id: 'rx_linked',
                    label: `Rx Linked (${reminders.filter((r) => Boolean(r.medicalRecordId)).length})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterMode(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    filterMode === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search medication or Rx..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900"
              />
            </div>
          </div>

          {filteredReminders.length === 0 ? (
            <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 px-4 py-10 text-center text-xs text-slate-500">
              {reminders.length === 0
                ? 'No medication reminders scheduled yet. Add a daily alert linked to your prescription on the left.'
                : 'No medication schedules match your current filter or search query.'}
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {filteredReminders.map((rem) => {
                const safePhoto = safeMedicinePhotoSrc(rem.boxPhotoUri);
                const linkedRx = rem.medicalRecordId
                  ? prescriptionById.get(rem.medicalRecordId)
                  : undefined;
                const patientLabel = rem.patientId ? patientNameById.get(rem.patientId) : null;
                const nextOcc = rem.isActive ? getNextReminderOccurrence(rem.reminderTimes) : null;
                const takenToday = wasTakenToday(rem.lastTakenAt);
                const forecast = forecastById.get(rem.id) ?? computeRefillForecast(rem);
                const isEditingRefill = editingRefillId === rem.id;
                const isBusy = busyReminderId === rem.id;

                return (
                  <div key={rem.id} className="py-4 first:pt-2 last:pb-1">
                    <div className="flex flex-wrap items-start gap-4">
                      {/* Medicine Box Visual Identification Thumbnail */}
                      <div className="shrink-0">
                        {safePhoto ? (
                          <button
                            type="button"
                            onClick={() =>
                              setLightboxPhoto({ src: safePhoto, title: rem.medicationName })
                            }
                            title="Inspect stored medicine box photo"
                            className="group relative block h-20 w-20 overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                          >
                            <img
                              src={safePhoto}
                              alt={`${rem.medicationName} medicine box`}
                              className="h-full w-full object-cover transition-transform duration-150 group-hover:scale-105"
                            />
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setCameraModalTarget({ mode: 'existing', reminder: rem })
                            }
                            className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-2 text-center text-[10px] font-medium text-slate-600 hover:border-teal-700 hover:bg-teal-50/40 hover:text-teal-800"
                          >
                            <Camera className="h-4 w-4 text-teal-700" />
                            <span>Snap Box</span>
                          </button>
                        )}
                      </div>

                      {/* Details & Controls */}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                          <span className="font-semibold text-slate-700">{rem.reminderCode}</span>
                          <span className="text-slate-300">·</span>
                          <span
                            className={`font-semibold ${
                              rem.isActive ? 'text-emerald-700' : 'text-slate-500'
                            }`}
                          >
                            {rem.isActive ? 'ACTIVE' : 'PAUSED'}
                          </span>
                          {nextOcc && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="font-sans font-semibold text-teal-800">
                                Next {nextOcc.label12} ({nextOcc.countdownText})
                              </span>
                            </>
                          )}
                          {takenToday && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="inline-flex items-center gap-1 font-sans font-semibold text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" />
                                Taken today
                              </span>
                            </>
                          )}
                        </div>

                        <h3 className="mt-1 text-sm font-semibold text-slate-900">
                          {rem.medicationName}
                        </h3>

                        {rem.dosageInstructions && (
                          <p className="mt-0.5 text-xs text-slate-600">{rem.dosageInstructions}</p>
                        )}

                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                          <span>
                            {linkedRx
                              ? `Rx ${linkedRx.recordCode}: ${linkedRx.title} (${linkedRx.issuerName})`
                              : 'Manual Daily Schedule'}
                          </span>
                          {patientLabel && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Patient: {patientLabel}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>
                            {safePhoto ? 'Medicine box photo URI stored' : 'No box photo captured yet'}
                          </span>
                        </div>

                        {/* Daily Alert Times */}
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-medium text-slate-500">Daily Alerts:</span>
                          {rem.reminderTimes.map((t, timeIdx) => (
                            <React.Fragment key={t}>
                              {timeIdx > 0 && (
                                <span aria-hidden="true" className="text-slate-300">
                                  ·
                                </span>
                              )}
                              <span className="font-mono font-semibold tabular-nums text-slate-900">
                                {formatTime24To12(t)}
                              </span>
                            </React.Fragment>
                          ))}
                        </div>

                        {/* Refill Tracker Forecast */}
                        <div className="mt-2.5 border-t border-slate-100 pt-2.5">
                          {forecast.isTracked ? (
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`font-mono font-bold uppercase ${
                                      forecast.status === 'exhausted'
                                        ? 'text-red-700'
                                        : forecast.status === 'refill_due'
                                          ? 'text-amber-800'
                                          : 'text-emerald-700'
                                    }`}
                                  >
                                    {forecast.status === 'exhausted'
                                      ? 'Out of Stock'
                                      : forecast.status === 'refill_due'
                                        ? `Refill Due · ${forecast.alertThresholdDays}d Alert`
                                        : 'Supply Nominal'}
                                  </span>
                                  <span aria-hidden="true" className="text-slate-300">
                                    ·
                                  </span>
                                  <span className="font-mono tabular-nums text-slate-800">
                                    {forecast.estimatedUnitsRemaining}
                                    {forecast.packSizeUnits ? `/${forecast.packSizeUnits}` : ''} units left
                                  </span>
                                  <span aria-hidden="true" className="text-slate-300">
                                    ·
                                  </span>
                                  <span className="font-mono tabular-nums text-slate-500">
                                    {forecast.dailyUnits}/day
                                  </span>
                                </div>

                                <span className="font-mono tabular-nums text-slate-700">
                                  {forecast.status === 'exhausted'
                                    ? 'Refill required now'
                                    : `Runs out ${forecast.runoutDateLabel} (${forecast.daysRemainingLabel})`}
                                </span>
                              </div>

                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                                <div
                                  className={`h-full transition-all duration-200 ${
                                    forecast.status === 'exhausted'
                                      ? 'bg-red-600'
                                      : forecast.status === 'refill_due'
                                        ? 'bg-amber-600'
                                        : 'bg-teal-700'
                                  }`}
                                  style={{ width: `${forecast.percentRemaining ?? 0}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-500">
                              Refill Tracker not configured · Add supply count to monitor runout and receive a 3-day advance refill alert.
                            </div>
                          )}
                        </div>

                        {/* Inline Refill / Supply Editor */}
                        {isEditingRefill && (
                          <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-900">
                                Update Supply & Refill Alert
                              </span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleQuickAddPackRefill(rem)}
                                className="inline-flex items-center gap-1 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                              >
                                <PackagePlus className="h-3 w-3" />
                                +1 Pack ({rem.packSizeUnits || 30} units)
                              </button>
                            </div>
                            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                              <div>
                                <label className="mb-0.5 block text-[10px] text-slate-600">
                                  Units Left
                                </label>
                                <input
                                  type="number"
                                  min={0}
                                  max={10000}
                                  step="0.5"
                                  value={editStockUnits}
                                  onChange={(e) => setEditStockUnits(e.target.value)}
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900"
                                />
                              </div>
                              <div>
                                <label className="mb-0.5 block text-[10px] text-slate-600">
                                  Units/Dose
                                </label>
                                <input
                                  type="number"
                                  min={0.25}
                                  max={100}
                                  step="0.25"
                                  value={editUnitsPerDose}
                                  onChange={(e) => setEditUnitsPerDose(e.target.value)}
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900"
                                />
                              </div>
                              <div>
                                <label className="mb-0.5 block text-[10px] text-slate-600">
                                  Pack Size
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={10000}
                                  step="1"
                                  value={editPackSize}
                                  onChange={(e) => setEditPackSize(e.target.value)}
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900"
                                />
                              </div>
                              <div>
                                <label className="mb-0.5 block text-[10px] text-slate-600">
                                  Alert Lead (Days)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={30}
                                  step="1"
                                  value={editAlertDays}
                                  onChange={(e) => setEditAlertDays(e.target.value)}
                                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs tabular-nums text-slate-900"
                                />
                              </div>
                            </div>
                            <div className="mt-2.5 flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingRefillId(null)}
                                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveRefillSettings(rem)}
                                className="rounded-lg bg-[#123B63] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#0F766E] disabled:opacity-50 transition-colors"
                              >
                                Save Supply
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Action Bar */}
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleMarkTaken(rem)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-700 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {takenToday ? 'Log Dose Again' : 'Mark Taken'}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openRefillEditor(rem)}
                            className="inline-flex items-center gap-1 rounded-lg border border-amber-700 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <PackagePlus className="h-3.5 w-3.5" />
                            {forecast.isTracked ? 'Log Refill' : 'Track Supply'}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleTestNativeNotification(rem)}
                            className="inline-flex items-center gap-1 rounded-lg border border-teal-700 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <BellRing className="h-3.5 w-3.5" />
                            Test Alert
                          </button>

                          {forecast.isTracked && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleTestRefillNotification(rem)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <Package className="h-3.5 w-3.5" />
                              Test Refill Alert
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setCameraModalTarget({ mode: 'existing', reminder: rem })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Camera className="h-3.5 w-3.5" />
                            {safePhoto ? 'Update Box Photo' : 'Capture Box Photo'}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleActive(rem)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            {rem.isActive ? (
                              <>
                                <Pause className="h-3.5 w-3.5" />
                                Pause
                              </>
                            ) : (
                              <>
                                <Play className="h-3.5 w-3.5" />
                                Resume
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteReminder(rem)}
                            aria-label={`Delete reminder ${rem.medicationName}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Camera Capture Modal */}
      {cameraModalTarget && (
        <MedicineBoxCameraModal
          medicationLabel={
            cameraModalTarget.mode === 'existing'
              ? cameraModalTarget.reminder.medicationName
              : medicationName.trim() || undefined
          }
          onCapture={(jpegDataUrl) => void handleCameraCaptured(jpegDataUrl)}
          onClose={() => setCameraModalTarget(null)}
        />
      )}

      {/* Full-Size Medicine Box Lightbox Modal */}
      {lightboxPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Medicine box photo preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4"
        >
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <div className="text-sm font-semibold text-slate-900">{lightboxPhoto.title}</div>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                aria-label="Close photo preview"
                className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="bg-slate-950 p-3">
              <img
                src={lightboxPhoto.src}
                alt={lightboxPhoto.title}
                className="mx-auto max-h-[70vh] w-auto rounded object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
