import React from 'react';
import { Clock3, ShieldCheck } from 'lucide-react';
import { I18N, type LanguageCode } from '../types/karncare.ts';

export interface VerifiedCaregiverBadgeProps {
  category: string;
  qualification?: string;
  experienceYears: number;
  verificationStatus: string;
  nursingCouncilRegNo?: string | null;
  language?: LanguageCode;
  variant?: 'inline' | 'compact';
}

export function getCertificationShortCode(category: string, qualification?: string): string {
  switch (category) {
    case 'bsc_nursing':
      return 'BSc Nursing';
    case 'gnm':
      return 'GNM';
    case 'anm':
      return 'ANM';
    case 'registered_nurse':
      return 'RN';
    case 'trained_caregiver':
      return 'Trained Caregiver';
    case 'caretaker':
      return 'Caretaker';
    default: {
      if (qualification) {
        const upper = qualification.toUpperCase();
        if (upper.includes('BSC')) return 'BSc Nursing';
        if (upper.includes('GNM')) return 'GNM';
        if (upper.includes('ANM')) return 'ANM';
      }
      return category.replace(/_/g, ' ').toUpperCase();
    }
  }
}

export const VerifiedCaregiverBadge: React.FC<VerifiedCaregiverBadgeProps> = ({
  category,
  qualification,
  experienceYears,
  verificationStatus,
  nursingCouncilRegNo,
  language = 'en',
  variant = 'inline',
}) => {
  const t = I18N[language] || I18N.en;
  const isVerified = verificationStatus === 'verified';
  const certCode = getCertificationShortCode(category, qualification);
  const safeYears = Number.isFinite(experienceYears) && experienceYears >= 0 ? Math.round(experienceYears) : 0;

  const tooltipParts = [
    isVerified ? t.verifiedCaregiverLabel : t.pendingVerificationLabel,
    qualification || certCode,
    `${safeYears} ${t.yrsExpShort}`,
    nursingCouncilRegNo ? `Reg: ${nursingCouncilRegNo}` : null,
  ].filter(Boolean);

  if (!isVerified) {
    return (
      <span
        title={tooltipParts.join(' · ')}
        className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 whitespace-nowrap shrink-0 tabular-nums"
      >
        <Clock3 className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>
          {t.pendingVerificationLabel} · {certCode} · {safeYears} {t.yrsExpShort}
        </span>
      </span>
    );
  }

  return (
    <span
      title={tooltipParts.join(' · ')}
      aria-label={`${t.verifiedCaregiverLabel}: ${certCode}, ${safeYears} ${t.yrsExpShort}`}
      className={`inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 whitespace-nowrap shrink-0 tabular-nums ${
        variant === 'compact'
          ? 'px-1.5 py-0.5 text-[10px] font-medium'
          : 'px-2 py-0.5 text-[11px] font-medium'
      }`}
    >
      <ShieldCheck className="h-3.5 w-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
      <span>{t.verifiedCaregiverLabel}</span>
      <span aria-hidden="true" className="text-emerald-400">
        ·
      </span>
      <span className="font-semibold text-emerald-900">{certCode}</span>
      <span aria-hidden="true" className="text-emerald-400">
        ·
      </span>
      <span>
        {safeYears} {t.yrsExpShort}
      </span>
    </span>
  );
};
