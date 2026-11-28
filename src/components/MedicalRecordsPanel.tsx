import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileKey2,
  FileText,
  FlaskConical,
  KeyRound,
  Lock,
  Pill,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { MedicalRecordItem } from '../types/karncare.ts';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function generateReadablePassphrase(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(10);
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  return `KRN-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 10)}`;
}

const MAX_CLIENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

type ExportModalTarget =
  | { mode: 'single'; record: MedicalRecordItem }
  | { mode: 'bundle'; filterType: 'all' | 'lab_report' | 'prescription'; count: number };

export const MedicalRecordsPanel: React.FC = () => {
  const { workspace, firebaseUser, apiFetch, refreshWorkspace } = useAuth();

  const records = workspace?.medicalRecords || [];
  const patients = workspace?.patients || [];
  const bookings = workspace?.bookings || [];

  const todayStr = new Date().toISOString().slice(0, 10);

  // Filter & Search state
  const [typeFilter, setTypeFilter] = useState<'all' | 'lab_report' | 'prescription'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Upload form state
  const [recordType, setRecordType] = useState<'lab_report' | 'prescription'>('lab_report');
  const [title, setTitle] = useState('');
  const [issuerName, setIssuerName] = useState('');
  const [recordDate, setRecordDate] = useState(todayStr);
  const [patientId, setPatientId] = useState('');
  const [bookingId, setBookingId] = useState('');
  const [clinicalNotes, setClinicalNotes] = useState('');
  const [selectedFile, setSelectedFile] = useState<{
    name: string;
    mimeType: string;
    sizeBytes: number;
    base64DataUrl: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [uploading, setUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Encrypted PDF password modal state
  const [exportTarget, setExportTarget] = useState<ExportModalTarget | null>(null);
  const [pdfPassword, setPdfPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const patientNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of patients) {
      map.set(p.id, p.patientName);
    }
    return map;
  }, [patients]);

  const bookingCodeById = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of bookings) {
      map.set(b.id, b.bookingCode);
    }
    return map;
  }, [bookings]);

  const sortedRecords = useMemo(() => {
    return [...records].sort((a, b) => {
      const dateCmp = (b.recordDate || '').localeCompare(a.recordDate || '');
      if (dateCmp !== 0) return dateCmp;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedRecords.filter((rec) => {
      if (typeFilter !== 'all' && rec.recordType !== typeFilter) return false;
      if (!q) return true;
      const patientLabel = (rec.patientId ? patientNameById.get(rec.patientId) : '') || '';
      return (
        rec.title.toLowerCase().includes(q) ||
        rec.issuerName.toLowerCase().includes(q) ||
        rec.recordCode.toLowerCase().includes(q) ||
        rec.clinicalNotes.toLowerCase().includes(q) ||
        rec.originalFileName.toLowerCase().includes(q) ||
        patientLabel.toLowerCase().includes(q)
      );
    });
  }, [sortedRecords, typeFilter, searchQuery, patientNameById]);

  const labReports = useMemo(
    () => sortedRecords.filter((r) => r.recordType === 'lab_report'),
    [sortedRecords]
  );
  const prescriptions = useMemo(
    () => sortedRecords.filter((r) => r.recordType === 'prescription'),
    [sortedRecords]
  );

  const exportEligibleCount =
    typeFilter === 'all'
      ? sortedRecords.length
      : typeFilter === 'lab_report'
        ? labReports.length
        : prescriptions.length;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrMsg(null);
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedFile(null);
      return;
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setSelectedFile(null);
      setErrMsg('Only PDF, JPEG, PNG, or WEBP medical files are supported.');
      return;
    }

    if (file.size <= 0 || file.size > MAX_CLIENT_BYTES) {
      setSelectedFile(null);
      setErrMsg('Selected file must be non-empty and under 5 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setSelectedFile({
          name: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          base64DataUrl: reader.result,
        });
      } else {
        setErrMsg('Unable to read the selected medical file.');
      }
    };
    reader.onerror = () => {
      setErrMsg('Failed to read the selected file from disk.');
    };
    reader.readAsDataURL(file);
  };

  const handleUploadRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setErrMsg('Attach a lab report or prescription file (PDF, JPG, PNG, or WEBP) before uploading.');
      return;
    }

    setUploading(true);
    setErrMsg(null);
    setStatusMsg(null);
    try {
      const res = await apiFetch('/api/v1/medical-records', {
        method: 'POST',
        body: JSON.stringify({
          recordType,
          title,
          issuerName,
          recordDate,
          clinicalNotes,
          patientId: patientId || null,
          bookingId: bookingId || null,
          fileName: selectedFile.name,
          mimeType: selectedFile.mimeType,
          fileBase64: selectedFile.base64DataUrl,
        }),
      });
      await refreshWorkspace();
      setTitle('');
      setIssuerName('');
      setClinicalNotes('');
      setPatientId('');
      setBookingId('');
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      setStatusMsg(
        `Encrypted medical record ${res?.medicalRecord?.recordCode || ''} stored securely in your chronological health vault.`
      );
    } catch (error: unknown) {
      setErrMsg(error instanceof Error ? error.message : 'Unable to upload medical record.');
    } finally {
      setUploading(false);
    }
  };

  const openPasswordModal = (target: ExportModalTarget) => {
    setExportTarget(target);
    setPdfPassword('');
    setShowPassword(false);
    setCopiedPassword(false);
    setModalError(null);
  };

  const handleCopyPassword = async () => {
    if (!pdfPassword) return;
    try {
      await navigator.clipboard.writeText(pdfPassword);
      setCopiedPassword(true);
      setTimeout(() => setCopiedPassword(false), 2000);
    } catch {
      setModalError('Clipboard access unavailable — please note down your passphrase manually.');
    }
  };

  const handleDownloadEncryptedPdf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exportTarget || !firebaseUser) return;

    const trimmed = pdfPassword.trim();
    if (trimmed.length < 6 || trimmed.length > 64) {
      setModalError('PDF password must be between 6 and 64 characters.');
      return;
    }

    setExportingPdf(true);
    setModalError(null);
    setErrMsg(null);

    try {
      const token = await firebaseUser.getIdToken();
      const endpoint =
        exportTarget.mode === 'single'
          ? `/api/v1/medical-records/${exportTarget.record.id}/encrypted-pdf`
          : '/api/v1/medical-records/export-encrypted-pdf';

      const payload =
        exportTarget.mode === 'single'
          ? { pdfPassword: trimmed }
          : {
              pdfPassword: trimmed,
              recordType: exportTarget.filterType === 'all' ? undefined : exportTarget.filterType,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        let message = `Encrypted PDF export failed (${res.status})`;
        try {
          const errJson = await res.json();
          if (errJson?.error) message = String(errJson.error);
        } catch {
          // Ignore non-JSON error body
        }
        throw new Error(message);
      }

      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const filenameMatch = disposition.match(/filename="?([^"]+)"?/i);
      const fallbackName =
        exportTarget.mode === 'single'
          ? `KARNCARE-${exportTarget.record.recordCode}-Encrypted.pdf`
          : `KARNCARE-Medical-History-Encrypted.pdf`;
      const downloadName = filenameMatch?.[1] || fallbackName;

      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = downloadName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);

      setStatusMsg(
        `Downloaded password-encrypted PDF (${downloadName}). Enter your chosen password to unlock it in any PDF viewer.`
      );
      setExportTarget(null);
      setPdfPassword('');
    } catch (error: unknown) {
      setModalError(error instanceof Error ? error.message : 'Unable to export encrypted PDF.');
    } finally {
      setExportingPdf(false);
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

      {/* Top Metrics Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Chronological Health Vault</span>
            <ShieldCheck className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {sortedRecords.length}
            </span>
            <span className="font-mono text-xs font-semibold text-teal-800">
              AES-256-GCM Encrypted
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            SHA-256 verified files with password-protected PDF export
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Uploaded Lab Reports</span>
            <FlaskConical className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {labReports.length}
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-600">
              {labReports[0]?.recordDate ? `Latest ${labReports[0].recordDate}` : 'No reports yet'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Blood panels, radiology scans & diagnostic summaries
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
            <span>Prescription History</span>
            <Pill className="h-4 w-4 text-teal-700" />
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold tabular-nums text-slate-900">
              {prescriptions.length}
            </span>
            <span className="font-mono text-xs tabular-nums text-slate-600">
              {prescriptions[0]?.recordDate
                ? `Latest ${prescriptions[0].recordDate}`
                : 'No prescriptions yet'}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Physician orders, discharge meds & nursing care plans
          </div>
        </div>
      </div>

      {/* Main Split Workspace: Upload Form + Chronological History */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Upload Lab Report / Prescription */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Upload className="h-4 w-4 text-teal-700" />
            <h2 className="text-base font-semibold text-slate-900">
              Upload Lab Report or Prescription
            </h2>
          </div>
          <p className="mt-2 text-xs text-slate-600">
            Store diagnostic PDFs or high-resolution scans in your family health vault. Uploaded files are encrypted at rest and ready for password-locked PDF sharing.
          </p>

          <form onSubmit={handleUploadRecord} className="mt-4 space-y-3 text-xs">
            <div>
              <label className="mb-1.5 block font-medium text-slate-700">Record Category</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setRecordType('lab_report')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    recordType === 'lab_report'
                      ? 'border-[#159B91] bg-[#159B91] text-white'
                      : 'border-slate-300 bg-white text-[#123B63] hover:bg-[#F7F9FB]'
                  }`}
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  Lab Report
                </button>
                <button
                  type="button"
                  onClick={() => setRecordType('prescription')}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    recordType === 'prescription'
                      ? 'border-[#123B63] bg-[#123B63] text-white'
                      : 'border-slate-300 bg-white text-[#123B63] hover:bg-[#F7F9FB]'
                  }`}
                >
                  <Pill className="h-3.5 w-3.5" />
                  Prescription
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">
                {recordType === 'lab_report' ? 'Report / Test Title' : 'Prescription Title'}
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={160}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  recordType === 'lab_report'
                    ? 'e.g. Complete Blood Count (CBC) & HbA1c Panel'
                    : 'e.g. Post-Hospitalisation Medication & Dressing Rx'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  {recordType === 'lab_report' ? 'Diagnostic Lab / Hospital' : 'Prescribing Clinician'}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={140}
                  value={issuerName}
                  onChange={(e) => setIssuerName(e.target.value)}
                  placeholder={
                    recordType === 'lab_report'
                      ? 'e.g. Anand Diagnostic Lab, Bengaluru'
                      : 'e.g. Dr. Kavitha Rao (KMC-61829)'
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">Report / Rx Date</label>
                <input
                  type="date"
                  required
                  max={todayStr}
                  value={recordDate}
                  onChange={(e) => setRecordDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs tabular-nums text-slate-900"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Patient Profile</label>
                <select
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  <option value="">Account Holder / Primary</option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.patientName} ({p.age}y)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block font-medium text-slate-700">
                  Linked Care Booking (Optional)
                </label>
                <select
                  value={bookingId}
                  onChange={(e) => setBookingId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                >
                  <option value="">None / General History</option>
                  {bookings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bookingCode} · {b.locality}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">
                Clinical Notes / Dosage Summary (Included in Encrypted PDF)
              </label>
              <textarea
                rows={2}
                maxLength={2000}
                value={clinicalNotes}
                onChange={(e) => setClinicalNotes(e.target.value)}
                placeholder="Key lab values, doctor directions, or nursing follow-up remarks..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
              />
            </div>

            <div>
              <label className="mb-1 block font-medium text-slate-700">
                Attachment File (PDF, JPG, PNG, WEBP · Max 5 MB)
              </label>
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="block w-full text-xs text-slate-700 file:mr-3 file:rounded-lg file:border-0 file:bg-[#123B63] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white hover:file:bg-[#0F766E]"
                />
                {selectedFile ? (
                  <div className="mt-2 flex items-center justify-between gap-2 font-mono text-[11px] text-teal-800">
                    <span className="truncate font-semibold">{selectedFile.name}</span>
                    <span className="shrink-0 tabular-nums">{formatBytes(selectedFile.sizeBytes)}</span>
                  </div>
                ) : (
                  <div className="mt-1.5 text-[11px] text-slate-500">
                    Magic-byte verified on upload and encrypted via AES-256-GCM.
                  </div>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={uploading || !selectedFile}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#159B91] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap transition-colors"
            >
              <Lock className="h-3.5 w-3.5" />
              {uploading ? 'Encrypting & Uploading Record...' : 'Encrypt & Save to Medical Records'}
            </button>
          </form>
        </div>

        {/* Right: Chronological Medical Records List */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-teal-700" />
                <h2 className="text-base font-semibold text-slate-900">
                  Chronological Lab Reports & Prescription History
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-slate-600">
                Sorted newest first by clinical record date. Export individual records or your full timeline as password-encrypted PDFs.
              </p>
            </div>

            <button
              type="button"
              disabled={exportEligibleCount === 0}
              onClick={() =>
                openPasswordModal({
                  mode: 'bundle',
                  filterType: typeFilter,
                  count: exportEligibleCount,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#123B63] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
            >
              <FileKey2 className="h-3.5 w-3.5" />
              Export Chronological PDF ({exportEligibleCount})
            </button>
          </div>

          {/* Filter & Search Toolbar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setTypeFilter('all')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  typeFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({sortedRecords.length})
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter('lab_report')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  typeFilter === 'lab_report'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Lab Reports ({labReports.length})
              </button>
              <button
                type="button"
                onClick={() => setTypeFilter('prescription')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  typeFilter === 'prescription'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Prescriptions ({prescriptions.length})
              </button>
            </div>

            <div className="relative min-w-[210px] flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search test, doctor, lab, or code..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900"
              />
            </div>
          </div>

          {/* Chronological Timeline Rows */}
          {filteredRecords.length === 0 ? (
            <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 px-4 py-10 text-center text-xs text-slate-500">
              {sortedRecords.length === 0
                ? 'No medical records uploaded yet. Add a lab report or prescription on the left.'
                : 'No records match your current category filter or search term.'}
            </div>
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {filteredRecords.map((rec) => {
                const patientLabel = rec.patientId ? patientNameById.get(rec.patientId) : null;
                const linkedBookingCode = rec.bookingId ? bookingCodeById.get(rec.bookingId) : null;
                const isLab = rec.recordType === 'lab_report';

                return (
                  <div key={rec.id} className="py-4 first:pt-2 last:pb-1">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                          <span className="font-semibold text-slate-900">{rec.recordDate}</span>
                          <span className="text-slate-300">·</span>
                          <span className="font-semibold text-slate-700">{rec.recordCode}</span>
                          <span className="text-slate-300">·</span>
                          <span
                            className={`font-semibold ${
                              isLab ? 'text-teal-800' : 'text-indigo-800'
                            }`}
                          >
                            {isLab ? 'LAB REPORT' : 'PRESCRIPTION'}
                          </span>
                          {patientLabel && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="font-sans font-medium text-slate-700">
                                Patient: {patientLabel}
                              </span>
                            </>
                          )}
                          {linkedBookingCode && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="text-slate-600">{linkedBookingCode}</span>
                            </>
                          )}
                        </div>

                        <h3 className="mt-1 text-sm font-semibold text-slate-900">{rec.title}</h3>
                        <div className="mt-0.5 text-xs font-medium text-slate-600">
                          Issued by: {rec.issuerName}
                        </div>

                        {rec.clinicalNotes && (
                          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                            {rec.clinicalNotes}
                          </p>
                        )}

                        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-slate-500 tabular-nums">
                          <span className="text-slate-700">{rec.originalFileName}</span>
                          <span>·</span>
                          <span>{formatBytes(rec.fileSizeBytes)}</span>
                          <span>·</span>
                          <span>
                            {rec.storageBackend === 'firebase_storage'
                              ? 'Firebase Cloud Storage'
                              : 'AES-256-GCM Vault'}
                          </span>
                          <span>·</span>
                          <span>SHA-256 {rec.sha256Checksum.slice(0, 12)}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openPasswordModal({ mode: 'single', record: rec })}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-teal-700 bg-white px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-50 whitespace-nowrap shrink-0"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download Encrypted PDF
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Password-Protected Encrypted PDF Modal */}
      {exportTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="encrypted-pdf-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
        >
          <div className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-teal-700" />
                <div>
                  <div className="font-mono text-[11px] font-semibold text-teal-800">
                    {exportTarget.mode === 'single'
                      ? exportTarget.record.recordCode
                      : 'CHRONOLOGICAL RECORD BUNDLE'}
                  </div>
                  <h3
                    id="encrypted-pdf-modal-title"
                    className="text-base font-bold text-slate-900"
                  >
                    Set PDF Encryption Password
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setExportTarget(null)}
                aria-label="Close encrypted PDF dialog"
                className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleDownloadEncryptedPdf} className="space-y-4 px-6 py-5 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-slate-700">
                {exportTarget.mode === 'single' ? (
                  <>
                    <div className="font-semibold text-slate-900">
                      {exportTarget.record.title}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      {exportTarget.record.issuerName} ·{' '}
                      <span className="font-mono tabular-nums">{exportTarget.record.recordDate}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="font-semibold text-slate-900">
                      Exporting {exportTarget.count}{' '}
                      {exportTarget.filterType === 'lab_report'
                        ? 'Lab Report'
                        : exportTarget.filterType === 'prescription'
                          ? 'Prescription'
                          : 'Medical'}
                      {exportTarget.count === 1 ? ' Record' : ' Records'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-600">
                      Generates a single chronological PDF protected with standard PDF document encryption.
                    </div>
                  </>
                )}
              </div>

              {modalError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                  {modalError}
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label htmlFor="pdf-encryption-password" className="font-medium text-slate-700">
                    Encryption Password (6–64 characters)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setPdfPassword(generateReadablePassphrase());
                      setShowPassword(true);
                      setCopiedPassword(false);
                      setModalError(null);
                    }}
                    className="inline-flex items-center gap-1 font-medium text-teal-800 hover:underline whitespace-nowrap"
                  >
                    <KeyRound className="h-3 w-3" />
                    Generate Passphrase
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <input
                      id="pdf-encryption-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      maxLength={64}
                      autoComplete="new-password"
                      value={pdfPassword}
                      onChange={(e) => {
                        setPdfPassword(e.target.value);
                        setModalError(null);
                      }}
                      placeholder="Enter or generate PDF password"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 pr-9 font-mono text-xs text-slate-900"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
                    >
                      {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={!pdfPassword}
                    onClick={handleCopyPassword}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {copiedPassword ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>

                <p className="mt-1.5 text-[11px] text-slate-500">
                  Your password is used once in memory to encrypt the PDF and is never stored on Karncare servers.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setExportTarget(null)}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={exportingPdf || pdfPassword.trim().length < 6}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  {exportingPdf ? 'Generating Encrypted PDF...' : 'Download Encrypted PDF'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
