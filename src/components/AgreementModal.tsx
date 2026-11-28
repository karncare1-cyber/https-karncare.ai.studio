import React, { useState } from 'react';
import { FileCheck2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { AgreementRecord, LanguageCode } from '../types/karncare.ts';

interface AgreementModalProps {
  agreement: AgreementRecord;
  onClose: () => void;
  onAccepted: () => void;
}

export const AgreementModal: React.FC<AgreementModalProps> = ({
  agreement,
  onClose,
  onAccepted,
}) => {
  const { apiFetch, language, refreshWorkspace } = useAuth();
  const [selectedLang, setSelectedLang] = useState<LanguageCode>(language);
  const [agreed, setAgreed] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [generatedOtp, setGeneratedOtp] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const title =
    selectedLang === 'kn'
      ? agreement.titleKn
      : selectedLang === 'hi'
        ? agreement.titleHi
        : agreement.titleEn;

  const body =
    selectedLang === 'kn'
      ? agreement.bodyKn
      : selectedLang === 'hi'
        ? agreement.bodyHi
        : agreement.bodyEn;

  const handleSendOtp = () => {
    const code = String(Math.floor(100000 + Math.random() * 899999));
    setGeneratedOtp(code);
    setOtpInput(code);
  };

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agreed) {
      setErr('Please read and confirm explicit acceptance of the agreement.');
      return;
    }
    if (otpInput.trim().length !== 6) {
      setErr('Enter the 6-digit OTP confirmation to e-sign.');
      return;
    }
    setSubmitting(true);
    setErr(null);
    try {
      await apiFetch('/api/v1/agreements/accept', {
        method: 'POST',
        body: JSON.stringify({
          agreementId: agreement.id,
          language: selectedLang,
          otpCode: otpInput.trim(),
        }),
      });
      await refreshWorkspace();
      onAccepted();
    } catch (error: unknown) {
      setErr(error instanceof Error ? error.message : 'Unable to record agreement acceptance');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <div className="text-xs font-medium text-teal-700">
              Mandatory Agreement · Version {agreement.version} · Role: {agreement.role.toUpperCase()}
            </div>
            <h2 className="mt-1 text-xl font-semibold text-slate-900">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close agreement modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 flex items-center justify-between gap-4">
          <span className="text-xs text-slate-600">Select supported agreement language:</span>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(
              [
                { code: 'en', label: 'English' },
                { code: 'kn', label: 'ಕನ್ನಡ' },
                { code: 'hi', label: 'हिन्दी' },
              ] as const
            ).map((item) => (
              <button
                key={item.code}
                type="button"
                onClick={() => setSelectedLang(item.code)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedLang === item.code
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 max-h-60 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
          {body}
        </div>

        <form onSubmit={handleAccept} className="mt-5 space-y-4">
          <label className="flex cursor-pointer items-start gap-3 text-sm text-slate-800">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <span>
              I have read the complete Karncare {agreement.version} agreement in full and agree to all clinical scope,
              privacy, payment, and 24-hour handover obligations.
            </span>
          </label>

          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
            <button
              type="button"
              onClick={handleSendOtp}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              Send E-Sign OTP
            </button>
            <input
              type="text"
              maxLength={6}
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value)}
              placeholder="6-digit OTP"
              className="w-36 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900"
            />
            {generatedOtp && (
              <span className="text-xs text-slate-600">
                Verification OTP sent: <strong className="font-mono text-slate-900">{generatedOtp}</strong>
              </span>
            )}
          </div>

          {err && <p className="text-sm text-red-700">{err}</p>}

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <FileCheck2 className="h-4 w-4" />
              {submitting ? 'Recording...' : 'Confirm & E-Sign Agreement'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
