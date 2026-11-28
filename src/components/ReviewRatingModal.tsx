import React, { useState } from 'react';
import { CheckCircle2, Star, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  REVIEW_FEEDBACK_TAGS,
  type MarketplaceProvider,
  type MarketplaceService,
  type MarketplaceStaff,
} from '../types/karncare.ts';

interface ReviewRatingModalProps {
  booking: any;
  staff?: MarketplaceStaff;
  provider?: MarketplaceProvider;
  service?: MarketplaceService;
  onClose: () => void;
  onSubmitted: (bookingCode: string) => void;
}

const StarSelector: React.FC<{
  label: string;
  sublabel?: string;
  value: number;
  onChange: (val: number) => void;
}> = ({ label, sublabel, value, onChange }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
    <div>
      <div className="text-xs font-semibold text-slate-900">{label}</div>
      {sublabel && <div className="text-[11px] text-slate-500">{sublabel}</div>}
    </div>
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          onClick={() => onChange(star)}
          aria-label={`Rate ${star} out of 5 stars for ${label}`}
          className="rounded p-1 hover:bg-slate-200/70 focus-visible:outline-2 focus-visible:outline-teal-700"
        >
          <Star
            className={`h-4 w-4 ${
              star <= value ? 'fill-amber-500 text-amber-500' : 'text-slate-300'
            }`}
          />
        </button>
      ))}
      <span className="ml-1.5 font-mono text-xs font-semibold text-slate-800 tabular-nums">
        {value}/5
      </span>
    </div>
  </div>
);

export const ReviewRatingModal: React.FC<ReviewRatingModalProps> = ({
  booking,
  staff,
  provider,
  service,
  onClose,
  onSubmitted,
}) => {
  const { apiFetch, refreshWorkspace, refreshMarketplace } = useAuth();

  const [staffRating, setStaffRating] = useState<number>(5);
  const [serviceRating, setServiceRating] = useState<number>(5);
  const [punctualityRating, setPunctualityRating] = useState<number>(5);
  const [selectedTags, setSelectedTags] = useState<string[]>(['Punctual Arrival', 'Compassionate Care']);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const serviceLabel =
    service?.title ||
    (booking.bookingType === 'equipment_rental'
      ? 'Medical Equipment Rental & Setup'
      : booking.bookingType === 'pharmacy_order'
        ? 'Verified Pharmacy Order'
        : booking.is24HourDuty
          ? '24-Hour Continuous Nursing Duty'
          : booking.shiftDurationHours
            ? `${booking.shiftDurationHours}-Hour Home Care Shift`
            : 'Home Healthcare Service');

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag].slice(0, 6)
    );
  };

  const overallPreview = Math.round(
    ((staff ? staffRating : serviceRating) + serviceRating + punctualityRating) / 3
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErr(null);
    try {
      await apiFetch('/api/v1/reviews', {
        method: 'POST',
        body: JSON.stringify({
          bookingId: booking.id,
          rating: overallPreview,
          staffRating: staff ? staffRating : null,
          serviceRating,
          punctualityRating,
          reviewTags: selectedTags,
          comment: comment.trim(),
        }),
      });
      await Promise.all([refreshWorkspace(), refreshMarketplace()]);
      onSubmitted(booking.bookingCode);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Unable to submit verified review');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="review-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
    >
      <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <div className="font-mono text-xs font-semibold text-teal-700 tabular-nums">
              VERIFIED POST-COMPLETION FEEDBACK · {booking.bookingCode}
            </div>
            <h3 id="review-modal-title" className="mt-0.5 text-base font-bold text-slate-900">
              Review & Rate Care Staff & Service
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review modal"
            className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-6 py-5 text-xs">
          {err && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-red-900">
              {err}
            </div>
          )}

          {/* Completed Service Context */}
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-slate-700">
            <div className="font-semibold text-slate-900">{serviceLabel}</div>
            <div className="mt-0.5 text-[11px] text-slate-600">
              {staff
                ? `Staff: ${staff.fullName} (${staff.staffCode} · ${staff.qualification})`
                : provider
                  ? `Provider: ${provider.name} (${provider.providerCode})`
                  : `Locality: ${booking.locality}`}
            </div>
          </div>

          {/* Separate Staff / Service / Punctuality Ratings */}
          <div className="space-y-2.5">
            {staff && (
              <StarSelector
                label="Assigned Staff Member"
                sublabel={`${staff.fullName} (${staff.staffCode})`}
                value={staffRating}
                onChange={setStaffRating}
              />
            )}
            <StarSelector
              label="Healthcare Service Quality"
              sublabel={serviceLabel}
              value={serviceRating}
              onChange={setServiceRating}
            />
            <StarSelector
              label="Punctuality & Clinical Hygiene"
              sublabel="On-time arrival, OTP check-in & care etiquette"
              value={punctualityRating}
              onChange={setPunctualityRating}
            />
          </div>

          {/* Interactive Feedback Highlight Selectors */}
          <div>
            <div className="font-semibold text-slate-800">Care Highlights (Select all that apply)</div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {REVIEW_FEEDBACK_TAGS.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`rounded-md border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block font-semibold text-slate-800">
              Detailed Patient / Family Feedback
            </label>
            <textarea
              rows={3}
              required
              placeholder="Share how the nurse, caretaker, or service performed during this completed visit..."
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900"
            />
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 pt-3">
            <div className="text-[11px] text-slate-600 tabular-nums">
              Overall Rating: <strong className="font-mono text-slate-900">{overallPreview}/5</strong>
            </div>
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
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {submitting ? 'Submitting...' : 'Submit Verified Review'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
