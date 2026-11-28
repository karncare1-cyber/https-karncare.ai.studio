import React, { useMemo, useRef, useState } from 'react';
import {
  Activity,
  Ambulance,
  BadgePercent,
  Building2,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GitCompare,
  HeartPulse,
  History,
  IndianRupee,
  MapPin,
  Package,
  Pill,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Stethoscope,
  UserCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import {
  CANONICAL_SPOKEN_LANGUAGES,
  SERVICE_AREAS,
  I18N,
  STAFF_AVAILABILITY_LABELS,
  STAFF_CATEGORY_LABELS,
  formatPaise,
  haversineKm,
  type MarketplaceProvider,
  type MarketplaceService,
  type MarketplaceStaff,
} from '../types/karncare.ts';
import { AgreementModal } from './AgreementModal.tsx';
import { VerifiedCaregiverBadge } from './VerifiedCaregiverBadge.tsx';

type MarketTab =
  | 'all'
  | 'nursing_care'
  | 'doctors'
  | 'hospitals_clinics'
  | 'pharmacy_equipment'
  | 'ambulance'
  | 'packages';

interface BookingDraft {
  kind: 'staff' | 'provider' | 'service';
  staff?: MarketplaceStaff;
  provider?: MarketplaceProvider;
  service?: MarketplaceService;
}

interface RecentlyViewedItem {
  kind: 'staff' | 'provider' | 'service';
  id: string;
  title: string;
  subtitle: string;
  locality: string;
  pricePaise: number;
  imageUrl?: string | null;
  ratingAvg?: number;
  viewedAt: number;
}

const RECENTLY_VIEWED_KEY = 'karncare_recently_viewed_v1';

interface FeaturedPackageCard {
  id: string;
  kicker: string;
  title: string;
  subtitle: string;
  metaLine: string;
  fallbackPricePaise: number;
  serviceMatchKeyword: string;
  defaultInstructions: string;
  imageUrl: string;
  imageAlt: string;
  targetTab: MarketTab;
}

const FEATURED_SEASONAL_CARDS: readonly FeaturedPackageCard[] = [
  {
    id: 'pkg-preventative-checkup',
    kicker: 'Seasonal Health Package',
    title: 'Preventative Health Checkups',
    subtitle: 'Full-body vitals screening, fasting blood panel sample pickup, ECG & KMC doctor review at home.',
    metaLine: 'Doctor + Nurse Visit · 12-Hour Report Turnaround',
    fallbackPricePaise: 150000,
    serviceMatchKeyword: 'Doctor Home Consultation',
    defaultInstructions: 'Seasonal Package: Preventative Health Checkups (Vitals, Fasting Blood Panel & Physician Review)',
    imageUrl: '/src/assets/images/banner_doctor_visit_1795854399880.jpg',
    imageAlt: 'Physician conducting a preventative health checkup at home with senior patient',
    targetTab: 'doctors',
  },
  {
    id: 'pkg-post-surgery-24h',
    kicker: '24-Hour Duty Governance',
    title: 'Post-Surgery & ICU Step-Down Care',
    subtitle: 'KNC-registered BSc & GNM nurses with Operations-governed replacement handover and Dual OTP + GPS check-in.',
    metaLine: '0% GST Nursing · Verified Relief Protocol',
    fallbackPricePaise: 265000,
    serviceMatchKeyword: '24-Hour Continuous Nursing',
    defaultInstructions: '24-Hour Post-Surgery & ICU Step-Down Nursing Care',
    imageUrl: '/src/assets/images/banner_icu_recovery_1795854398740.jpg',
    imageAlt: 'Registered nurse monitoring blood pressure for an elderly patient at home in Bengaluru',
    targetTab: 'nursing_care',
  },
  {
    id: 'pkg-seasonal-immunity',
    kicker: 'Seasonal Wellness Drive',
    title: 'Senior Immunity & Vitals Monitoring',
    subtitle: 'Bedside vitals check, respiratory assessment, sterile dressing care & daily medication tracker setup.',
    metaLine: 'One-Time Nurse Visit · Same-Day Arrival',
    fallbackPricePaise: 75000,
    serviceMatchKeyword: 'One-Time Nurse Visit',
    defaultInstructions: 'Seasonal Package: Senior Immunity, Vitals Monitoring & Medication Review',
    imageUrl: '/src/assets/images/hero_home_care_1795693516639.jpg',
    imageAlt: 'Compassionate home healthcare nurse checking senior patient vitals at home',
    targetTab: 'nursing_care',
  },
  {
    id: 'pkg-discharge-bundle',
    kicker: 'Hospital-to-Home Bundle',
    title: 'Complete Discharge Recovery Package',
    subtitle: 'Coordinated home nursing shifts, medical equipment setup, pharmacy delivery & follow-up care plan.',
    metaLine: 'Multi-Partner Bundle · Itemised GST Invoice',
    fallbackPricePaise: 480000,
    serviceMatchKeyword: 'Hospital-to-Home Recovery',
    defaultInstructions: 'Hospital-to-Home Recovery Coordination Package',
    imageUrl: '/src/assets/images/card_nursing_package_1795854400060.jpg',
    imageAlt: 'Home medical recovery equipment and nursing kit prepared for patient discharge',
    targetTab: 'packages',
  },
];

const CARE_OFFERS = [
  {
    id: 'offer-credit-250',
    code: 'KARN250',
    title: '₹250 Off Care Booking',
    subtitle: 'Instant Service Credit discount on nursing shifts & packages',
    actionLabel: 'Apply ₹250 Credit',
    applyCredit: true,
    tab: 'all' as MarketTab,
  },
  {
    id: 'offer-gst-exempt',
    code: 'TAXFREE',
    title: '0% GST on Home Nursing',
    subtitle: 'Healthcare exemption on ANM, GNM & BSc Nurse shifts',
    actionLabel: 'Explore Nursing',
    applyCredit: false,
    tab: 'nursing_care' as MarketTab,
  },
  {
    id: 'offer-discharge-bundle',
    code: 'RECOVER14',
    title: 'Hospital-to-Home Savings',
    subtitle: 'Bundled equipment + nursing + doctor follow-up rates',
    actionLabel: 'View Packages',
    applyCredit: true,
    tab: 'packages' as MarketTab,
  },
  {
    id: 'offer-ambulance-priority',
    code: 'ALS24X7',
    title: 'Priority ALS Transport',
    subtitle: 'Fixed transparent fare with paramedic support across Bengaluru',
    actionLabel: 'Check Ambulance',
    applyCredit: false,
    tab: 'ambulance' as MarketTab,
  },
] as const;

function getStaffShowcaseImage(staff: MarketplaceStaff): string {
  if (staff.avatarUrl) return staff.avatarUrl;
  if (staff.category === 'gnm' || staff.category === 'anm') {
    return '/src/assets/images/avatar_nurse_kavitha_1795854400768.jpg';
  }
  if (staff.category === 'bsc_nursing' || staff.category === 'registered_nurse') {
    return '/src/assets/images/avatar_nurse_ananya_1795693516569.jpg';
  }
  return '/src/assets/images/avatar_caretaker_kiran_1795693518291.jpg';
}

function getProviderShowcaseImage(provider: MarketplaceProvider): string {
  if (provider.avatarUrl) return provider.avatarUrl;
  switch (provider.providerType) {
    case 'doctor':
      return '/src/assets/images/avatar_doctor_raghav_1795693517925.jpg';
    case 'ambulance':
      return '/src/assets/images/card_ambulance_service_1795854399868.jpg';
    case 'pharmacy':
    case 'equipment_vendor':
      return '/src/assets/images/card_nursing_package_1795854400060.jpg';
    case 'hospital':
    case 'clinic':
      return '/src/assets/images/banner_doctor_visit_1795854399880.jpg';
    default:
      return '/src/assets/images/banner_icu_recovery_1795854398740.jpg';
  }
}

function getServiceShowcaseImage(service: MarketplaceService, index: number): string {
  if (service.category === 'medical_transport') {
    return '/src/assets/images/card_ambulance_service_1795854399868.jpg';
  }
  if (service.isPackage || service.category === 'hospital_home' || service.category === 'package') {
    return index % 2 === 0
      ? '/src/assets/images/card_nursing_package_1795854400060.jpg'
      : '/src/assets/images/banner_icu_recovery_1795854398740.jpg';
  }
  if (service.category === 'one_time_visit') {
    return '/src/assets/images/banner_doctor_visit_1795854399880.jpg';
  }
  return '/src/assets/images/hero_home_care_1795693516639.jpg';
}

export const MarketplaceView: React.FC<{ onNavigatePortal: () => void }> = ({ onNavigatePortal }) => {
  const {
    firebaseUser,
    signInWithGoogle,
    marketplace,
    marketplaceLoading,
    workspace,
    language,
    selectedServiceArea,
    selectServiceArea,
    apiFetch,
    refreshWorkspace,
  } = useAuth();

  const t = I18N[language] || I18N.en;
  const [activeTab, setActiveTab] = useState<MarketTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const selectedLocality = selectedServiceArea;
  const [languageFilter, setLanguageFilter] = useState('All');

  const spokenLanguageOptions = useMemo(() => {
    const seen = new Set<string>(CANONICAL_SPOKEN_LANGUAGES);
    for (const s of marketplace.staff) {
      for (const lang of s.languages || []) {
        if (lang && lang.trim()) seen.add(lang.trim());
      }
    }
    for (const p of marketplace.providers) {
      for (const lang of p.languages || []) {
        if (lang && lang.trim()) seen.add(lang.trim());
      }
    }
    return Array.from(seen).sort((a, b) => {
      const idxA = CANONICAL_SPOKEN_LANGUAGES.indexOf(a);
      const idxB = CANONICAL_SPOKEN_LANGUAGES.indexOf(b);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [marketplace.staff, marketplace.providers]);

  const [qualificationFilter, setQualificationFilter] = useState('All');
  const [availabilityFilter, setAvailabilityFilter] = useState('All');
  const [maxPriceInr, setMaxPriceInr] = useState<number>(6000);
  const [highestRatedOnly, setHighestRatedOnly] = useState(false);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [underBudgetOnly, setUnderBudgetOnly] = useState(false);
  const [shift24hReadyOnly, setShift24hReadyOnly] = useState(false);
  const [compareStaffIds, setCompareStaffIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);

  const [recentlyViewed, setRecentlyViewed] = useState<RecentlyViewedItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(RECENTLY_VIEWED_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const [bookingDraft, setBookingDraft] = useState<BookingDraft | null>(null);
  const [shiftHours, setShiftHours] = useState<number>(12);
  const [address, setAddress] = useState('42, 12th Main Road, HAL 2nd Stage, Indiranagar, Bengaluru');
  const [careInstructions, setCareInstructions] = useState('');
  const [scheduledDate, setScheduledDate] = useState(() => {
    const dt = new Date(Date.now() + 90 * 60 * 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
      dt.getHours()
    )}:${pad(dt.getMinutes())}`;
  });
  const [applyCredit, setApplyCredit] = useState(false);
  const [referralCodeInput, setReferralCodeInput] = useState('');
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  const [bookingSuccess, setBookingSuccess] = useState<{ code: string; invoiceNo: string; otp: string } | null>(null);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [showAgreementPrompt, setShowAgreementPrompt] = useState(false);
  const [offerAppliedNotice, setOfferAppliedNotice] = useState<string | null>(null);

  const catalogAnchorRef = useRef<HTMLDivElement | null>(null);
  const featuredCarouselRef = useRef<HTMLDivElement | null>(null);

  const recordRecentlyViewed = (item: Omit<RecentlyViewedItem, 'viewedAt'>) => {
    setRecentlyViewed((prev) => {
      const next = [
        { ...item, viewedAt: Date.now() },
        ...prev.filter((p) => !(p.kind === item.kind && p.id === item.id)),
      ].slice(0, 6);
      try {
        window.localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  const openStaffBooking = (staff: MarketplaceStaff) => {
    recordRecentlyViewed({
      kind: 'staff',
      id: staff.id,
      title: staff.fullName,
      subtitle: STAFF_CATEGORY_LABELS[staff.category] || staff.qualification,
      locality: staff.serviceArea,
      pricePaise: staff.shift12hPaise,
      imageUrl: getStaffShowcaseImage(staff),
      ratingAvg: staff.ratingAvg,
    });
    setBookingDraft({ kind: 'staff', staff });
    setShiftHours(12);
    setBookingSuccess(null);
  };

  const openProviderBooking = (prov: MarketplaceProvider) => {
    recordRecentlyViewed({
      kind: 'provider',
      id: prov.id,
      title: prov.name,
      subtitle: prov.providerType.replace(/_/g, ' '),
      locality: prov.locality,
      pricePaise: prov.basePricePaise,
      imageUrl: getProviderShowcaseImage(prov),
      ratingAvg: prov.ratingAvg,
    });
    setBookingDraft({ kind: 'provider', provider: prov });
    setShiftHours(1);
    setBookingSuccess(null);
  };

  const openServiceBooking = (srv: MarketplaceService, idx: number, presetInstructions?: string) => {
    recordRecentlyViewed({
      kind: 'service',
      id: srv.id,
      title: srv.title,
      subtitle: srv.isPackage ? 'Care Package' : `${srv.durationHours ?? 1}h Service`,
      locality: selectedLocality.name,
      pricePaise: srv.basePricePaise,
      imageUrl: getServiceShowcaseImage(srv, idx),
    });
    setBookingDraft({ kind: 'service', service: srv });
    setShiftHours(srv.durationHours ?? 1);
    setCareInstructions(presetInstructions ?? '');
    setBookingSuccess(null);
  };

  const handleBookFeaturedPackage = (card: FeaturedPackageCard, idx: number) => {
    const matchedService =
      marketplace.services.find((s) =>
        s.title.toLowerCase().includes(card.serviceMatchKeyword.toLowerCase())
      ) || marketplace.services[0];

    if (matchedService) {
      openServiceBooking(matchedService, idx, card.defaultInstructions);
      return;
    }

    setActiveTab(card.targetTab);
    setQualificationFilter('All');
    catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  const scrollFeaturedCarousel = (direction: 'prev' | 'next') => {
    const el = featuredCarouselRef.current;
    if (!el) return;
    const offset = direction === 'next' ? 380 : -380;
    el.scrollBy({ left: offset, behavior: 'smooth' });
  };

  const customerAcceptedAgreement = useMemo(() => {
    if (!workspace) return false;
    return workspace.agreementAcceptances.some((a) => a.role === 'customer' && a.otpConfirmed);
  }, [workspace]);

  const customerAgreement = useMemo(
    () => marketplace.agreements.find((a) => a.role === 'customer') || marketplace.agreements[0],
    [marketplace.agreements]
  );

  const filteredStaff = useMemo(() => {
    if (!['all', 'nursing_care'].includes(activeTab)) return [];
    return marketplace.staff
      .map((s) => ({
        ...s,
        distanceKm: haversineKm(selectedLocality.lat, selectedLocality.lng, s.lat, s.lng),
      }))
      .filter((s) => {
        if (qualificationFilter !== 'All' && s.category !== qualificationFilter) return false;
        if (availabilityFilter === 'available' && s.availabilityStatus !== 'available') return false;
        if (availabilityFilter === 'active_pool' && !['available', 'on_duty'].includes(s.availabilityStatus)) {
          return false;
        }
        if (availabilityFilter === 'on_duty' && s.availabilityStatus !== 'on_duty') return false;
        if (availabilityFilter === 'off_duty' && s.availabilityStatus !== 'off_duty') return false;
        if (verifiedOnly && s.verificationStatus !== 'verified') return false;
        if (highestRatedOnly && s.ratingAvg < 450) return false;
        if (underBudgetOnly && s.shift12hPaise > 150000) return false;
        if (
          shift24hReadyOnly &&
          (s.shift24hPaise <= 0 || ['off_duty', 'suspended'].includes(s.availabilityStatus))
        ) {
          return false;
        }
        if (languageFilter !== 'All' && !s.languages.includes(languageFilter)) return false;
        if (s.shift12hPaise / 100 > maxPriceInr) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const match =
            s.fullName.toLowerCase().includes(q) ||
            s.qualification.toLowerCase().includes(q) ||
            s.serviceArea.toLowerCase().includes(q) ||
            s.skills.some((sk) => sk.toLowerCase().includes(q));
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) =>
        highestRatedOnly
          ? b.ratingAvg - a.ratingAvg || a.distanceKm - b.distanceKm
          : a.distanceKm - b.distanceKm
      );
  }, [
    marketplace.staff,
    activeTab,
    selectedLocality,
    qualificationFilter,
    availabilityFilter,
    verifiedOnly,
    highestRatedOnly,
    underBudgetOnly,
    shift24hReadyOnly,
    languageFilter,
    maxPriceInr,
    searchQuery,
  ]);

  const staffingCounts = useMemo(() => {
    const onDuty = marketplace.staff.filter((s) => s.availabilityStatus === 'on_duty').length;
    const available = marketplace.staff.filter((s) => s.availabilityStatus === 'available').length;
    const offDuty = marketplace.staff.filter((s) => s.availabilityStatus === 'off_duty').length;
    return { onDuty, available, offDuty };
  }, [marketplace.staff]);

  const filteredProviders = useMemo(() => {
    const typeMap: Record<MarketTab, string[] | null> = {
      all: null,
      nursing_care: ['agency'],
      doctors: ['doctor'],
      hospitals_clinics: ['hospital', 'clinic'],
      pharmacy_equipment: ['pharmacy', 'equipment_vendor'],
      ambulance: ['ambulance'],
      packages: [],
    };
    const allowed = typeMap[activeTab];
    if (allowed && allowed.length === 0) return [];

    return marketplace.providers
      .map((p) => ({
        ...p,
        distanceKm: haversineKm(selectedLocality.lat, selectedLocality.lng, p.lat, p.lng),
      }))
      .filter((p) => {
        if (allowed && !allowed.includes(p.providerType)) return false;
        if (verifiedOnly && !p.isVerified) return false;
        if (highestRatedOnly && p.ratingAvg < 450) return false;
        if (underBudgetOnly && p.basePricePaise > 150000) return false;
        if (languageFilter !== 'All' && !p.languages.includes(languageFilter)) return false;
        if (p.basePricePaise / 100 > maxPriceInr) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          const match =
            p.name.toLowerCase().includes(q) ||
            p.locality.toLowerCase().includes(q) ||
            p.specialties.some((sp) => sp.toLowerCase().includes(q));
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) =>
        highestRatedOnly
          ? b.ratingAvg - a.ratingAvg || a.distanceKm - b.distanceKm
          : a.distanceKm - b.distanceKm
      );
  }, [
    marketplace.providers,
    activeTab,
    selectedLocality,
    availabilityFilter,
    verifiedOnly,
    highestRatedOnly,
    underBudgetOnly,
    languageFilter,
    maxPriceInr,
    searchQuery,
  ]);

  const popularStaffAndDoctors = useMemo(() => {
    const topStaff = [...marketplace.staff]
      .filter((s) => s.availabilityStatus !== 'suspended')
      .sort((a, b) => b.ratingAvg - a.ratingAvg)
      .slice(0, 3);
    const topProviders = [...marketplace.providers]
      .sort((a, b) => b.ratingAvg - a.ratingAvg)
      .slice(0, 3);
    return { topStaff, topProviders };
  }, [marketplace.staff, marketplace.providers]);

  const toggleCompare = (staffId: string) => {
    setCompareStaffIds((prev) => {
      if (prev.includes(staffId)) return prev.filter((id) => id !== staffId);
      if (prev.length >= 3) return prev;
      return [...prev, staffId];
    });
  };

  const comparedStaff = marketplace.staff.filter((s) => compareStaffIds.includes(s.id));

  const computeCheckoutBreakdown = () => {
    if (!bookingDraft) return { service: 0, travel: 0, platform: 0, gst: 0, discount: 0, total: 0 };
    let service = 0;
    let travel = 10000;
    let platform = 8000;
    let gst = 0;

    if (bookingDraft.kind === 'staff' && bookingDraft.staff) {
      const st = bookingDraft.staff;
      service =
        shiftHours === 24
          ? st.shift24hPaise
          : shiftHours === 12
            ? st.shift12hPaise
            : shiftHours === 10
              ? st.shift10hPaise
              : shiftHours === 8
                ? st.shift8hPaise
                : st.oneTimeVisitPaise;
    } else if (bookingDraft.kind === 'provider' && bookingDraft.provider) {
      const prov = bookingDraft.provider;
      service = prov.basePricePaise;
      travel = prov.travelFeePaise;
      if (prov.providerType === 'pharmacy' || prov.providerType === 'equipment_vendor') {
        gst = Math.round(service * 0.12);
      }
    } else if (bookingDraft.kind === 'service' && bookingDraft.service) {
      service = bookingDraft.service.basePricePaise;
      travel = bookingDraft.service.travelFeePaise;
      platform = bookingDraft.service.platformFeePaise;
    }

    const discount = applyCredit ? 25000 : 0;
    const total = Math.max(0, service + travel + platform + gst - discount);
    return { service, travel, platform, gst, discount, total };
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      await signInWithGoogle();
      return;
    }
    if (!customerAcceptedAgreement && customerAgreement) {
      setShowAgreementPrompt(true);
      return;
    }
    if (!bookingDraft) return;

    setBookingSubmitting(true);
    setBookingError(null);
    try {
      const payload =
        bookingDraft.kind === 'staff' && bookingDraft.staff
          ? {
              bookingType: shiftHours === 1 ? 'one_time_visit' : 'shift_care',
              assignedStaffId: bookingDraft.staff.id,
              shiftDurationHours: shiftHours === 1 ? null : shiftHours,
              locality: selectedLocality.name,
              address,
              lat: selectedLocality.lat,
              lng: selectedLocality.lng,
              careInstructions,
              scheduledStart: scheduledDate,
              applyCreditDiscount: applyCredit,
              referralCode: referralCodeInput.trim() || undefined,
            }
          : bookingDraft.kind === 'provider' && bookingDraft.provider
            ? {
                bookingType:
                  bookingDraft.provider.providerType === 'doctor'
                    ? 'one_time_visit'
                    : bookingDraft.provider.providerType,
                providerId: bookingDraft.provider.id,
                locality: selectedLocality.name,
                address,
                lat: selectedLocality.lat,
                lng: selectedLocality.lng,
                careInstructions,
                scheduledStart: scheduledDate,
                applyCreditDiscount: applyCredit,
                referralCode: referralCodeInput.trim() || undefined,
              }
            : {
                bookingType: bookingDraft.service?.isPackage ? 'package' : 'shift_care',
                serviceId: bookingDraft.service?.id,
                shiftDurationHours: bookingDraft.service?.durationHours,
                locality: selectedLocality.name,
                address,
                lat: selectedLocality.lat,
                lng: selectedLocality.lng,
                careInstructions,
                scheduledStart: scheduledDate,
                applyCreditDiscount: applyCredit,
                referralCode: referralCodeInput.trim() || undefined,
              };

      const res = await apiFetch('/api/v1/bookings', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setReferralCodeInput('');
      await refreshWorkspace();
      setBookingSuccess({
        code: res.booking.bookingCode,
        invoiceNo: res.invoice.invoiceNumber,
        otp: res.booking.customerOtp,
      });
    } catch (error: unknown) {
      setBookingError(error instanceof Error ? error.message : 'Booking failed');
    } finally {
      setBookingSubmitting(false);
    }
  };

  const categoryTiles = [
    {
      id: 'all',
      qual: 'All',
      label: 'All Care',
      icon: Sparkles,
      idleAvatar: 'border-[#123B63]/20 bg-[#123B63]/10 text-[#123B63]',
      activeAvatar: 'border-[#123B63] bg-[#123B63] text-white ring-2 ring-[#159B91] ring-offset-2',
    },
    {
      id: 'nursing_care',
      qual: 'bsc_nursing',
      label: 'Nursing',
      icon: HeartPulse,
      idleAvatar: 'border-[#159B91]/30 bg-[#159B91]/15 text-[#0F766E]',
      activeAvatar: 'border-[#159B91] bg-[#159B91] text-white ring-2 ring-[#123B63] ring-offset-2',
    },
    {
      id: 'nursing_care',
      qual: 'gnm',
      label: 'GNM Nurses',
      icon: Activity,
      idleAvatar: 'border-[#123B63]/20 bg-[#123B63]/10 text-[#123B63]',
      activeAvatar: 'border-[#123B63] bg-[#123B63] text-white ring-2 ring-[#159B91] ring-offset-2',
    },
    {
      id: 'nursing_care',
      qual: 'trained_caregiver',
      label: 'Caregivers',
      icon: UserCheck,
      idleAvatar: 'border-[#D9B66F]/55 bg-[#D9B66F]/25 text-[#123B63]',
      activeAvatar: 'border-[#159B91] bg-[#159B91] text-white ring-2 ring-[#D9B66F] ring-offset-2',
    },
    {
      id: 'doctors',
      qual: 'All',
      label: 'Doctor',
      icon: Stethoscope,
      idleAvatar: 'border-[#123B63]/20 bg-[#123B63]/10 text-[#123B63]',
      activeAvatar: 'border-[#123B63] bg-[#123B63] text-white ring-2 ring-[#159B91] ring-offset-2',
    },
    {
      id: 'hospitals_clinics',
      qual: 'All',
      label: 'Hospitals',
      icon: Building2,
      idleAvatar: 'border-[#159B91]/30 bg-[#159B91]/15 text-[#0F766E]',
      activeAvatar: 'border-[#159B91] bg-[#159B91] text-white ring-2 ring-[#123B63] ring-offset-2',
    },
    {
      id: 'pharmacy_equipment',
      qual: 'All',
      label: 'Pharmacy',
      icon: Pill,
      idleAvatar: 'border-[#D9B66F]/55 bg-[#D9B66F]/25 text-[#123B63]',
      activeAvatar: 'border-[#123B63] bg-[#123B63] text-white ring-2 ring-[#D9B66F] ring-offset-2',
    },
    {
      id: 'ambulance',
      qual: 'All',
      label: 'Ambulance',
      icon: Ambulance,
      idleAvatar: 'border-[#123B63]/25 bg-[#123B63]/12 text-[#123B63]',
      activeAvatar: 'border-[#123B63] bg-[#123B63] text-[#D9B66F] ring-2 ring-[#159B91] ring-offset-2',
    },
    {
      id: 'packages',
      qual: 'All',
      label: 'Care Plans',
      icon: Package,
      idleAvatar: 'border-[#159B91]/30 bg-[#159B91]/15 text-[#0F766E]',
      activeAvatar: 'border-[#159B91] bg-[#159B91] text-white ring-2 ring-[#123B63] ring-offset-2',
    },
  ] as const;

  const reopenRecentlyViewed = (item: RecentlyViewedItem) => {
    if (item.kind === 'staff') {
      const found = marketplace.staff.find((s) => s.id === item.id);
      if (found) openStaffBooking(found);
    } else if (item.kind === 'provider') {
      const found = marketplace.providers.find((p) => p.id === item.id);
      if (found) openProviderBooking(found);
    } else {
      const found = marketplace.services.find((s) => s.id === item.id);
      if (found) openServiceBooking(found, 0);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-5 sm:space-y-8 sm:px-6 sm:py-6">
      {/* 1. Top Horizontal Scrollable Healthcare Category Strip (Circular Brand Avatars) */}
      <section aria-label="Healthcare categories" className="rounded-2xl border border-[#123B63]/10 bg-white px-4 py-4 shadow-sm sm:px-6">
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-bold tracking-tight text-[#123B63] sm:text-base">
            Quick Care Categories
          </h2>
          <span className="text-xs text-slate-500">Swipe &amp; tap to filter</span>
        </div>
        <div className="flex gap-3 overflow-x-auto px-1.5 py-2 snap-x snap-mandatory no-scrollbar sm:gap-5">
          {categoryTiles.map((tile) => {
            const Icon = tile.icon;
            const isSelected = activeTab === tile.id && qualificationFilter === tile.qual;
            return (
              <button
                key={`${tile.id}-${tile.label}`}
                type="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setActiveTab(tile.id);
                  setQualificationFilter(tile.qual);
                }}
                className="group flex min-w-[78px] min-h-[44px] shrink-0 snap-start flex-col items-center gap-2 py-1 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#159B91] sm:min-w-[88px]"
              >
                <span
                  className={`flex h-14 w-14 items-center justify-center rounded-full border transition-transform duration-150 group-hover:scale-105 group-active:scale-95 sm:h-16 sm:w-16 ${
                    isSelected ? `${tile.activeAvatar} shadow-md` : tile.idleAvatar
                  }`}
                >
                  <Icon className="h-6 w-6" />
                </span>
                <span
                  className={`text-xs whitespace-nowrap transition-colors ${
                    isSelected ? 'font-bold text-[#123B63]' : 'font-semibold text-slate-700 group-hover:text-[#0F766E]'
                  }`}
                >
                  {tile.label}
                </span>
                <span
                  aria-hidden="true"
                  className={`h-0.5 w-6 rounded-full transition-opacity ${
                    isSelected ? 'bg-[#159B91] opacity-100' : 'opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Zomato-Style Premium Location Header & Large Search Bar */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#0F766E]">
              <MapPin className="h-4 w-4 text-[#159B91]" />
              <span>Delivering Verified Home Care in</span>
              <span className="font-semibold text-[#123B63]">{selectedLocality.label}</span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-slate-500">Lavikarnshika Home Nursing LLP</span>
            </div>
            <h1 className="mt-2 text-balance text-2xl font-bold tracking-tight text-[#123B63] sm:text-3xl">
              {t.heroTitle}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {t.heroSubtitle}
            </p>
          </div>

          {/* Live Roster Quick Stats */}
          <div className="flex shrink-0 items-center gap-4 rounded-2xl border border-slate-200 bg-[#F7F9FB] px-4 py-3 text-xs">
            <div>
              <div className="font-mono text-lg font-bold tabular-nums text-[#123B63]">
                {marketplace.staff.length + marketplace.providers.length}
              </div>
              <div className="text-slate-500">Verified Partners</div>
            </div>
            <div className="h-8 w-px bg-slate-200" />
            <div>
              <div className="font-mono text-lg font-bold tabular-nums text-[#0F766E]">
                {staffingCounts.available + staffingCounts.onDuty}
              </div>
              <div className="text-slate-500">Active Nurses</div>
            </div>
            <div className="h-8 w-px bg-slate-200" />
            <div>
              <div className="font-mono text-lg font-bold tabular-nums text-[#123B63]">24x7</div>
              <div className="text-slate-500">Ops Handover</div>
            </div>
          </div>
        </div>

        {/* Large Prominent Zomato-Style Search + Location Selector */}
        <div className="mt-5 flex flex-col gap-3 sm:flex-row">
          <div className="relative sm:w-64 shrink-0">
            <MapPin className="pointer-events-none absolute left-3.5 top-3.5 h-4.5 w-4.5 text-[#159B91]" />
            <select
              aria-label="Select Bengaluru care locality"
              value={selectedLocality.id}
              onChange={(e) => selectServiceArea(e.target.value)}
              className="h-12 w-full rounded-xl border border-slate-200 bg-[#F7F9FB] pl-10 pr-4 text-sm font-semibold text-[#123B63] focus:border-[#159B91] focus:bg-white focus:outline-none"
            >
              {SERVICE_AREAS.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.label}
                </option>
              ))}
            </select>
          </div>

          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-4 top-3.5 h-5 w-5 text-[#159B91]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="h-12 w-full rounded-xl border border-slate-200 bg-[#F7F9FB] pl-12 pr-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#159B91] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#159B91]/15"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search query"
                className="absolute right-3 top-3 rounded-lg p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Interactive Quick-Filter Buttons Below Search Bar */}
        <div
          role="group"
          aria-label="Quick service listing filters"
          className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5"
        >
          <div className="flex max-w-full items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
            <button
              type="button"
              aria-pressed={availabilityFilter === 'available'}
              onClick={() =>
                setAvailabilityFilter((prev) => (prev === 'available' ? 'All' : 'available'))
              }
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                availabilityFilter === 'available'
                  ? 'border-[#159B91] bg-[#159B91] text-white shadow-sm'
                  : 'border-[#123B63]/15 bg-[#F7F9FB] text-[#123B63] hover:border-[#159B91] hover:bg-white hover:text-[#0F766E]'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              Available Now
            </button>

            <button
              type="button"
              aria-pressed={highestRatedOnly}
              onClick={() => setHighestRatedOnly((prev) => !prev)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                highestRatedOnly
                  ? 'border-[#123B63] bg-[#123B63] text-white shadow-sm'
                  : 'border-[#123B63]/15 bg-[#F7F9FB] text-[#123B63] hover:border-[#159B91] hover:bg-white hover:text-[#0F766E]'
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 shrink-0 ${
                  highestRatedOnly ? 'fill-[#D9B66F] text-[#D9B66F]' : 'text-[#D9B66F]'
                }`}
              />
              Highest Rated
            </button>

            <button
              type="button"
              aria-pressed={verifiedOnly}
              onClick={() => setVerifiedOnly((prev) => !prev)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                verifiedOnly
                  ? 'border-[#159B91] bg-[#159B91] text-white shadow-sm'
                  : 'border-[#123B63]/15 bg-[#F7F9FB] text-[#123B63] hover:border-[#159B91] hover:bg-white hover:text-[#0F766E]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              Verified
            </button>

            <button
              type="button"
              aria-pressed={underBudgetOnly}
              onClick={() => setUnderBudgetOnly((prev) => !prev)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                underBudgetOnly
                  ? 'border-[#123B63] bg-[#123B63] text-white shadow-sm'
                  : 'border-[#123B63]/15 bg-[#F7F9FB] text-[#123B63] hover:border-[#159B91] hover:bg-white hover:text-[#0F766E]'
              }`}
            >
              <IndianRupee className="h-3.5 w-3.5 shrink-0" />
              Under ₹1,500
            </button>

            <button
              type="button"
              aria-pressed={shift24hReadyOnly}
              onClick={() => setShift24hReadyOnly((prev) => !prev)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                shift24hReadyOnly
                  ? 'border-[#123B63] bg-[#123B63] text-white shadow-sm'
                  : 'border-[#123B63]/15 bg-[#F7F9FB] text-[#123B63] hover:border-[#159B91] hover:bg-white hover:text-[#0F766E]'
              }`}
            >
              <Clock className="h-3.5 w-3.5 shrink-0" />
              24h Shift Ready
            </button>
          </div>

          <div className="flex items-center gap-3 text-xs shrink-0">
            <span className="font-mono font-semibold tabular-nums text-[#0F766E]">
              {filteredStaff.length + filteredProviders.length} matching listings
            </span>
            {(availabilityFilter === 'available' ||
              highestRatedOnly ||
              verifiedOnly ||
              underBudgetOnly ||
              shift24hReadyOnly) && (
              <button
                type="button"
                onClick={() => {
                  setAvailabilityFilter('All');
                  setHighestRatedOnly(false);
                  setVerifiedOnly(false);
                  setUnderBudgetOnly(false);
                  setShift24hReadyOnly(false);
                }}
                className="font-semibold text-[#123B63] underline-offset-2 hover:text-[#0F766E] hover:underline"
              >
                Clear filters
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 3. Featured Services & Seasonal Health Packages Carousel (Directly Under Search Bar) */}
      <section aria-label="Featured services and seasonal health packages">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#123B63]">
              Featured Services &amp; Seasonal Health Packages
            </h2>
            <p className="text-xs text-slate-500">
              Curated preventative checkups &amp; recovery plans ready for instant home booking
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => scrollFeaturedCarousel('prev')}
              aria-label="Scroll featured services left"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#123B63]/20 bg-white text-[#123B63] hover:border-[#159B91] hover:text-[#0F766E] transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollFeaturedCarousel('next')}
              aria-label="Scroll featured services right"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#123B63]/20 bg-white text-[#123B63] hover:border-[#159B91] hover:text-[#0F766E] transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div
          ref={featuredCarouselRef}
          className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory no-scrollbar"
        >
          {FEATURED_SEASONAL_CARDS.map((card, idx) => {
            const matchedService = marketplace.services.find((s) =>
              s.title.toLowerCase().includes(card.serviceMatchKeyword.toLowerCase())
            );
            const displayPricePaise = matchedService?.basePricePaise ?? card.fallbackPricePaise;
            return (
              <article
                key={card.id}
                className="flex w-[86%] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-2xl border border-[#123B63]/15 bg-[#123B63] text-white shadow-sm transition-transform duration-150 hover:-translate-y-0.5 sm:w-[360px] lg:w-[390px]"
              >
                <div className="relative h-44 w-full bg-[#0d2d4d]">
                  <img
                    src={card.imageUrl}
                    alt={card.imageAlt}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#123B63] via-[#123B63]/35 to-transparent" />
                  <div className="absolute bottom-3 left-4 right-4">
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#D9B66F]">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                      <span>{card.kicker}</span>
                    </div>
                    <h3 className="mt-0.5 text-lg font-bold leading-snug text-white">
                      {card.title}
                    </h3>
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between p-5 pt-3">
                  <div>
                    <p className="text-xs leading-relaxed text-slate-200">{card.subtitle}</p>
                    <div className="mt-2.5 text-[11px] font-medium text-[#D9B66F]/90">
                      {card.metaLine}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-white/10 pt-3.5">
                    <div>
                      <div className="text-[10px] font-medium text-slate-300">Starting Package Rate</div>
                      <div className="font-mono text-lg font-bold tabular-nums text-white">
                        {formatPaise(displayPricePaise)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBookFeaturedPackage(card, idx)}
                      className="min-h-[40px] rounded-xl bg-[#159B91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] shadow-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                      Book Now
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 4. Offers & Healthcare Discounts Strip */}
      <section aria-label="Healthcare offers and discounts">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BadgePercent className="h-4.5 w-4.5 text-[#159B91]" />
            <h2 className="text-lg font-bold text-[#123B63]">Care Offers & Fee Benefits</h2>
          </div>
          {offerAppliedNotice && (
            <span className="text-xs font-semibold text-[#0F766E]">{offerAppliedNotice}</span>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {CARE_OFFERS.map((offer) => (
            <button
              key={offer.id}
              type="button"
              onClick={() => {
                if (offer.applyCredit) setApplyCredit(true);
                setActiveTab(offer.tab);
                setQualificationFilter('All');
                setOfferAppliedNotice(`${offer.code}: ${offer.title} selected for your next booking.`);
                catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 text-left transition-all hover:border-[#D9B66F] hover:shadow-sm"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold tracking-wider text-[#123B63]">
                    {offer.code}
                  </span>
                  <span className="text-[11px] font-semibold text-[#0F766E]">{offer.actionLabel}</span>
                </div>
                <div className="mt-1.5 text-sm font-bold text-[#123B63]">{offer.title}</div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">{offer.subtitle}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* 5. Recently Viewed Providers (shown when user has interacted with cards) */}
      {recentlyViewed.length > 0 && (
        <section aria-label="Recently viewed healthcare providers">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-[#159B91]" />
              <h2 className="text-lg font-bold text-[#123B63]">Recently Viewed Providers</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setRecentlyViewed([]);
                try {
                  window.localStorage.removeItem(RECENTLY_VIEWED_KEY);
                } catch {
                  // Ignore
                }
              }}
              className="text-xs font-medium text-slate-500 hover:text-[#123B63]"
            >
              Clear history
            </button>
          </div>
          <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar">
            {recentlyViewed.map((item) => (
              <button
                key={`${item.kind}-${item.id}`}
                type="button"
                onClick={() => reopenRecentlyViewed(item)}
                className="flex w-64 shrink-0 items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left transition-all hover:border-[#159B91] hover:shadow-sm"
              >
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="h-14 w-14 shrink-0 rounded-xl object-cover border border-slate-200"
                  />
                ) : (
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-[#123B63]/10 text-[#123B63]">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-[#123B63]">{item.title}</div>
                  <div className="truncate text-[11px] text-slate-500">
                    {item.subtitle} · {item.locality}
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-xs font-mono font-semibold tabular-nums text-[#0F766E]">
                    <span>{formatPaise(item.pricePaise)}</span>
                    {item.ratingAvg && (
                      <span className="inline-flex items-center gap-0.5 text-[#123B63]">
                        <Star className="h-3 w-3 fill-[#D9B66F] text-[#D9B66F]" />
                        {(item.ratingAvg / 100).toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 6. Recommended & Popular Care Services Showcase */}
      {(activeTab === 'all' || activeTab === 'packages') && marketplace.services.length > 0 && (
        <section aria-label="Recommended and popular care services">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-lg font-bold text-[#123B63]">Recommended Care Plans & Popular Packages</h2>
              <p className="text-xs text-slate-500">Transparent stage-by-stage provider attribution across Bengaluru</p>
            </div>
            <span className="font-mono text-xs font-medium text-[#0F766E] tabular-nums">
              {marketplace.services.length} curated plans
            </span>
          </div>
          <div className="flex gap-4 overflow-x-auto pb-2 no-scrollbar lg:grid lg:grid-cols-2 lg:overflow-visible">
            {marketplace.services.map((srv, idx) => (
              <div
                key={srv.id}
                className="flex min-w-[300px] shrink-0 flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm transition-transform hover:-translate-y-0.5 lg:min-w-0"
              >
                <div className="relative h-44 w-full bg-slate-100">
                  <img
                    src={getServiceShowcaseImage(srv, idx)}
                    alt={srv.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#123B63]/85 via-[#123B63]/20 to-transparent" />
                  <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-2 text-white">
                    <div>
                      <div className="font-mono text-[11px] font-medium text-[#D9B66F]">
                        {srv.code} · {srv.isPackage ? 'Multi-Partner Package' : `${srv.durationHours ?? 1} Hour Service`}
                      </div>
                      <h3 className="mt-0.5 text-base font-bold leading-snug text-white">{srv.title}</h3>
                    </div>
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between p-5">
                  <div>
                    <p className="text-sm text-slate-600">{srv.description}</p>
                    {srv.isPackage && srv.packageComponents.length > 0 && (
                      <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
                        {srv.packageComponents.map((comp) => (
                          <div key={comp.stage} className="flex items-center justify-between py-2 text-xs">
                            <div>
                              <div className="font-semibold text-[#123B63]">{comp.stage}</div>
                              <div className="text-slate-500">
                                {comp.providerType} · {comp.scope}
                              </div>
                            </div>
                            <span className="font-mono font-semibold tabular-nums text-slate-800">
                              {formatPaise(comp.pricePaise)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4">
                    <div>
                      <div className="font-mono text-lg font-bold tabular-nums text-[#123B63]">
                        {formatPaise(srv.basePricePaise)}
                      </div>
                      <div className="text-xs text-slate-500">
                        + Travel {formatPaise(srv.travelFeePaise)} · Platform {formatPaise(srv.platformFeePaise)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openServiceBooking(srv, idx)}
                      className="rounded-xl bg-[#159B91] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0F766E] transition-colors whitespace-nowrap shrink-0"
                    >
                      {t.bookNow}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 7. Popular Quick Picks Shelf */}
      {activeTab === 'all' && popularStaffAndDoctors.topStaff.length > 0 && (
        <section aria-label="Popular top rated caregivers near you">
          <div className="mb-3 flex items-baseline justify-between">
            <h2 className="text-lg font-bold text-[#123B63]">Top-Rated Specialists Near {selectedLocality.name}</h2>
            <span className="text-xs text-slate-500">Verified clinical credentials & punctual arrival</span>
          </div>
          <div className="flex gap-3.5 overflow-x-auto pb-2 no-scrollbar">
            {popularStaffAndDoctors.topStaff.map((st) => {
              const dist = haversineKm(selectedLocality.lat, selectedLocality.lng, st.lat, st.lng);
              return (
                <button
                  key={`pop-${st.id}`}
                  type="button"
                  onClick={() => openStaffBooking(st)}
                  className="flex w-72 shrink-0 items-center gap-3.5 rounded-2xl border border-slate-200/90 bg-white p-3.5 text-left transition-all hover:border-[#159B91] hover:shadow-sm"
                >
                  <img
                    src={getStaffShowcaseImage(st)}
                    alt={st.fullName}
                    referrerPolicy="no-referrer"
                    className="h-16 w-16 shrink-0 rounded-xl object-cover border border-slate-200"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-bold text-[#123B63]">{st.fullName}</span>
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-[#123B63] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#D9B66F] shrink-0">
                        <Star className="h-2.5 w-2.5 fill-[#D9B66F]" />
                        {(st.ratingAvg / 100).toFixed(1)}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-xs text-slate-600">
                      {STAFF_CATEGORY_LABELS[st.category] || st.qualification}
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                      <span>{dist} km away</span>
                      <span className="font-mono font-semibold text-[#0F766E]">
                        {formatPaise(st.shift12hPaise)} / 12h
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* 8. Interactive Filter Bar + Roster Anchor */}
      <section ref={catalogAnchorRef} className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex max-w-full items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-[#123B63]/15 bg-[#F7F9FB] p-1">
            {(
              [
                { id: 'all', label: 'All Services' },
                { id: 'nursing_care', label: 'Nurses & Caretakers' },
                { id: 'doctors', label: 'Doctors' },
                { id: 'hospitals_clinics', label: 'Hospitals & Clinics' },
                { id: 'pharmacy_equipment', label: 'Pharmacy & Equipment' },
                { id: 'ambulance', label: 'Ambulance' },
                { id: 'packages', label: 'Care Packages' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === tab.id
                    ? 'bg-[#123B63] text-white shadow-sm'
                    : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter by qualification"
              value={qualificationFilter}
              onChange={(e) => setQualificationFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-[#F7F9FB] px-3 py-1.5 text-xs font-medium text-[#123B63]"
            >
              <option value="All">All Qualifications</option>
              <option value="bsc_nursing">BSc Nursing</option>
              <option value="gnm">GNM Nurse</option>
              <option value="anm">ANM Nurse</option>
              <option value="trained_caregiver">Trained Caregiver</option>
              <option value="caretaker">Home Caretaker</option>
            </select>

            <select
              aria-label="Filter by availability"
              value={availabilityFilter}
              onChange={(e) => setAvailabilityFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-[#F7F9FB] px-3 py-1.5 text-xs font-medium text-[#123B63]"
            >
              <option value="All">All Availability</option>
              <option value="available">Available Now</option>
              <option value="active_pool">Available & On-Duty</option>
              <option value="on_duty">On-Duty Only</option>
              <option value="off_duty">Off-Duty Only</option>
            </select>

            <select
              aria-label="Filter by language"
              value={languageFilter}
              onChange={(e) => setLanguageFilter(e.target.value)}
              className="rounded-xl border border-slate-200 bg-[#F7F9FB] px-3 py-1.5 text-xs font-medium text-[#123B63]"
            >
              <option value="All">{t.allLanguagesLabel}</option>
              {spokenLanguageOptions.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-[#F7F9FB] px-3 py-1 text-xs text-[#123B63]">
              <span className="font-mono font-semibold tabular-nums">Max ₹{maxPriceInr}</span>
              <input
                type="range"
                aria-label="Maximum shift price in INR"
                min={500}
                max={6000}
                step={250}
                value={maxPriceInr}
                onChange={(e) => setMaxPriceInr(Number(e.target.value))}
                className="w-20 accent-[#159B91]"
              />
            </div>

            {compareStaffIds.length > 0 && (
              <button
                type="button"
                onClick={() => setShowCompare(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#159B91] bg-teal-50 px-3 py-1.5 text-xs font-semibold text-[#0F766E] whitespace-nowrap shrink-0"
              >
                <GitCompare className="h-3.5 w-3.5" />
                Compare ({compareStaffIds.length})
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 9. Large Staff Service Cards (Nearby Verified Nurses & Caretakers) */}
      {filteredStaff.length > 0 && (
        <section>
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-bold text-[#123B63]">
              Verified Nurses & Home Caretakers near {selectedLocality.name}
            </h2>
            <span className="font-mono text-xs tabular-nums text-slate-600">
              {filteredStaff.length} shown · {staffingCounts.onDuty} on-duty · {staffingCounts.available} available · {staffingCounts.offDuty} off-duty
            </span>
          </div>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filteredStaff.map((staff) => {
              const isNurse = ['anm', 'gnm', 'bsc_nursing', 'registered_nurse'].includes(staff.category);
              const isCompared = compareStaffIds.includes(staff.id);
              const isOffDuty =
                staff.availabilityStatus === 'off_duty' || staff.availabilityStatus === 'suspended';
              const availabilityLabel =
                STAFF_AVAILABILITY_LABELS[staff.availabilityStatus] || staff.availabilityStatus;
              const availabilityColor =
                staff.availabilityStatus === 'on_duty'
                  ? 'bg-[#123B63] text-white'
                  : staff.availabilityStatus === 'available'
                    ? 'bg-[#159B91] text-white'
                    : staff.availabilityStatus === 'off_duty'
                      ? 'bg-slate-700 text-slate-100'
                      : 'bg-amber-600 text-white';
              const etaMins = Math.max(15, Math.round(staff.distanceKm * 6 + 12));

              return (
                <div
                  key={staff.id}
                  className={`flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md ${
                    isOffDuty ? 'opacity-85' : ''
                  }`}
                >
                  {/* Visual Media Header */}
                  <div>
                    <div className="relative h-44 w-full bg-slate-100">
                      <img
                        src={getStaffShowcaseImage(staff)}
                        alt={staff.fullName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover object-top"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/15 to-transparent" />
                      <div className="absolute left-3 top-3">
                        <span className={`rounded-lg px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wide ${availabilityColor}`}>
                          {availabilityLabel}
                        </span>
                      </div>
                      <div className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg bg-[#123B63]/95 px-2 py-1 font-mono text-xs font-bold text-[#D9B66F] tabular-nums">
                        <Star className="h-3 w-3 fill-[#D9B66F]" />
                        {(staff.ratingAvg / 100).toFixed(1)}
                      </div>
                      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs text-white">
                        <span className="font-medium text-slate-100">
                          {STAFF_CATEGORY_LABELS[staff.category] || staff.category}
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] tabular-nums text-[#D9B66F]">
                          <Clock className="h-3 w-3" />
                          {etaMins} mins · {staff.distanceKm} km
                        </span>
                      </div>
                    </div>

                    <div className="p-5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-bold text-[#123B63]">{staff.fullName}</h3>
                        <VerifiedCaregiverBadge
                          category={staff.category}
                          qualification={staff.qualification}
                          experienceYears={staff.experienceYears}
                          verificationStatus={staff.verificationStatus}
                          nursingCouncilRegNo={staff.nursingCouncilRegNo}
                          language={language}
                        />
                      </div>
                      <div className="mt-1 text-xs text-slate-500 tabular-nums">
                        {staff.staffCode} · {staff.serviceArea} · {staff.ratingCount} verified reviews
                      </div>

                      <div className="mt-3.5 space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-600">
                        <div>
                          <strong className="font-semibold text-[#123B63]">Qualification:</strong> {staff.qualification}
                          {staff.nursingCouncilRegNo ? ` · Reg ${staff.nursingCouncilRegNo}` : ''}
                        </div>
                        <div>
                          <strong className="font-semibold text-[#123B63]">Languages:</strong> {staff.languages.join(', ')}
                        </div>
                        <div className="line-clamp-2">
                          <strong className="font-semibold text-[#123B63]">Skills:</strong> {staff.skills.join(' · ')}
                        </div>
                        <div>
                          <strong className="font-semibold text-[#123B63]">Clinical Scope:</strong>{' '}
                          {isNurse
                            ? 'Qualified nursing procedures & vital care'
                            : 'Non-medical personal hygiene, mobility & companionship'}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 bg-[#F7F9FB]/60 px-5 py-4">
                    <div className="flex items-baseline justify-between text-xs text-slate-600">
                      <span>12h Shift / 24h Duty</span>
                      <span className="font-mono text-sm font-bold tabular-nums text-[#123B63]">
                        {formatPaise(staff.shift12hPaise)} / {formatPaise(staff.shift24hPaise)}
                      </span>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => toggleCompare(staff.id)}
                        className={`rounded-xl border px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          isCompared
                            ? 'border-[#159B91] bg-teal-50 text-[#0F766E]'
                            : 'border-slate-300 bg-white text-[#123B63] hover:bg-slate-50'
                        }`}
                      >
                        {isCompared ? 'In Compare' : 'Compare'}
                      </button>
                      <button
                        type="button"
                        disabled={isOffDuty}
                        onClick={() => openStaffBooking(staff)}
                        className="rounded-xl bg-[#159B91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 whitespace-nowrap shrink-0 transition-colors"
                      >
                        {isOffDuty ? 'Currently Off-Duty' : 'Book Shift / Visit'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 10. Nearby Partner Marketplace Providers */}
      {filteredProviders.length > 0 && (
        <section>
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-xl font-bold text-[#123B63]">
              Nearby Healthcare Providers — Doctors, Hospitals, Pharmacies & Ambulance
            </h2>
            <span className="font-mono text-xs text-slate-500">{filteredProviders.length} active partners</span>
          </div>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filteredProviders.map((prov) => (
              <div
                key={prov.id}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
              >
                <div>
                  <div className="relative h-40 w-full bg-slate-100">
                    <img
                      src={getProviderShowcaseImage(prov)}
                      alt={prov.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#123B63]/80 via-[#123B63]/20 to-transparent" />
                    <div className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-lg bg-[#123B63]/95 px-2 py-1 font-mono text-xs font-bold text-[#D9B66F] tabular-nums">
                      <Star className="h-3 w-3 fill-[#D9B66F]" />
                      {(prov.ratingAvg / 100).toFixed(1)}
                    </div>
                    <div className="absolute bottom-3 left-4 right-4 text-white">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#D9B66F]">
                        {prov.providerType.replace('_', ' ')} · {prov.providerCode}
                      </div>
                      <h3 className="mt-0.5 line-clamp-1 text-base font-bold text-white">{prov.name}</h3>
                    </div>
                  </div>

                  <div className="space-y-2 p-5 text-xs text-slate-600">
                    <div className="flex items-center justify-between text-[#123B63] font-medium">
                      <span>{prov.locality}, Bengaluru</span>
                      <span className="font-mono tabular-nums text-[#0F766E]">{prov.distanceKm} km away</span>
                    </div>
                    <div>
                      <strong className="font-semibold text-[#123B63]">Licence:</strong> {prov.licenceType} ({prov.registrationNumber})
                    </div>
                    <div>
                      <strong className="font-semibold text-[#123B63]">Languages:</strong> {prov.languages.join(', ')}
                    </div>
                    <div>
                      <strong className="font-semibold text-[#123B63]">Scope:</strong> {prov.specialties.join(' · ')}
                    </div>
                    {prov.catalogItems && prov.catalogItems.length > 0 && (
                      <div className="mt-2 border-t border-slate-100 pt-2">
                        <div className="font-semibold text-[#123B63]">Available Inventory:</div>
                        {prov.catalogItems.slice(0, 2).map((item) => (
                          <div key={item.sku} className="mt-0.5 flex justify-between text-xs text-slate-600">
                            <span className="truncate">{item.name}</span>
                            <span className="ml-2 font-mono font-semibold tabular-nums text-[#123B63]">
                              {formatPaise(item.pricePaise)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 bg-[#F7F9FB]/60 px-5 py-4">
                  <div>
                    <div className="font-mono text-base font-bold tabular-nums text-[#123B63]">
                      {formatPaise(prov.basePricePaise)}
                    </div>
                    <div className="text-xs text-slate-500">Configurable partner rate</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openProviderBooking(prov)}
                    className="rounded-xl bg-[#123B63] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0f3152] whitespace-nowrap shrink-0 transition-colors"
                  >
                    Book / Order
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {marketplaceLoading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Loading verified Bengaluru healthcare providers...
        </div>
      )}

      {/* Side-by-Side Comparison Modal */}
      {showCompare && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-4xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <h3 className="text-lg font-bold text-[#123B63]">Compare Care Providers Side-by-Side</h3>
              <button
                type="button"
                onClick={() => setShowCompare(false)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-4">Attribute</th>
                    {comparedStaff.map((s) => (
                      <th key={s.id} className="px-4 py-2 font-semibold text-[#123B63]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>
                            {s.fullName} ({s.staffCode})
                          </span>
                          <VerifiedCaregiverBadge
                            category={s.category}
                            qualification={s.qualification}
                            experienceYears={s.experienceYears}
                            verificationStatus={s.verificationStatus}
                            nursingCouncilRegNo={s.nursingCouncilRegNo}
                            language={language}
                            variant="compact"
                          />
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  <tr>
                    <td className="py-2.5 pr-4 font-medium">Category</td>
                    {comparedStaff.map((s) => (
                      <td key={s.id} className="px-4 py-2.5">{STAFF_CATEGORY_LABELS[s.category]}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-medium">Qualification</td>
                    {comparedStaff.map((s) => (
                      <td key={s.id} className="px-4 py-2.5">{s.qualification}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-medium">Experience</td>
                    {comparedStaff.map((s) => (
                      <td key={s.id} className="px-4 py-2.5 tabular-nums">{s.experienceYears} years</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-medium">Languages</td>
                    {comparedStaff.map((s) => (
                      <td key={s.id} className="px-4 py-2.5">{s.languages.join(', ')}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-2.5 pr-4 font-medium">8h / 12h / 24h Rate</td>
                    {comparedStaff.map((s) => (
                      <td key={s.id} className="px-4 py-2.5 font-mono tabular-nums">
                        {formatPaise(s.shift8hPaise)} / {formatPaise(s.shift12hPaise)} / {formatPaise(s.shift24hPaise)}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Booking & Itemised Invoice Checkout Modal */}
      {bookingDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs font-semibold text-[#0F766E]">Verified Booking & Itemised Invoice Preview</div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <h3 className="text-lg font-bold text-[#123B63]">
                    {bookingDraft.staff?.fullName || bookingDraft.provider?.name || bookingDraft.service?.title}
                  </h3>
                  {bookingDraft.staff && (
                    <VerifiedCaregiverBadge
                      category={bookingDraft.staff.category}
                      qualification={bookingDraft.staff.qualification}
                      experienceYears={bookingDraft.staff.experienceYears}
                      verificationStatus={bookingDraft.staff.verificationStatus}
                      nursingCouncilRegNo={bookingDraft.staff.nursingCouncilRegNo}
                      language={language}
                      variant="compact"
                    />
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setBookingDraft(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {bookingSuccess ? (
              <div className="mt-5 space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                  <div className="flex items-center gap-2 font-semibold">
                    <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                    Booking Confirmed & Invoice Generated
                  </div>
                  <div className="mt-2 space-y-1 font-mono text-xs tabular-nums">
                    <div>Booking ID: {bookingSuccess.code}</div>
                    <div>Invoice No: {bookingSuccess.invoiceNo}</div>
                    <div>Customer Attendance OTP: {bookingSuccess.otp}</div>
                  </div>
                  <p className="mt-2 text-xs text-emerald-800">
                    Share the 6-digit Attendance OTP only when the verified professional arrives at your home.
                  </p>
                </div>
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setBookingDraft(null);
                      onNavigatePortal();
                    }}
                    className="rounded-xl bg-[#159B91] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0F766E]"
                  >
                    Open Customer Care Portal
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleConfirmBooking} className="mt-4 space-y-4">
                {bookingDraft.kind === 'staff' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Select Shift Duration / Visit</label>
                    <div className="mt-1.5 grid grid-cols-5 gap-1.5 rounded-xl bg-[#F7F9FB] p-1 border border-slate-200/80">
                      {[
                        { h: 1, label: '1x Visit' },
                        { h: 8, label: '8 Hours' },
                        { h: 10, label: '10 Hours' },
                        { h: 12, label: '12 Hours' },
                        { h: 24, label: '24 Hours' },
                      ].map((opt) => (
                        <button
                          key={opt.h}
                          type="button"
                          onClick={() => setShiftHours(opt.h)}
                          className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                            shiftHours === opt.h
                              ? 'bg-[#123B63] text-white shadow-sm'
                              : 'text-slate-600 hover:text-[#123B63]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {shiftHours === 24 && (
                      <p className="mt-1.5 text-xs text-amber-700">
                        24-hour assignment includes Operations-governed replacement and customer handover confirmation.
                      </p>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Scheduled Date & Time</label>
                    <input
                      type="datetime-local"
                      value={scheduledDate}
                      onChange={(e) => setScheduledDate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Service City & Locality</label>
                    <input
                      type="text"
                      value={selectedLocality.label}
                      readOnly
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-[#F7F9FB] px-3 py-2 text-xs text-slate-700"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">Patient Home Address</label>
                  <input
                    type="text"
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700">Care Instructions / Clinical Notes</label>
                  <textarea
                    rows={2}
                    value={careInstructions}
                    onChange={(e) => setCareInstructions(e.target.value)}
                    placeholder="Medication timings, mobility limits, vitals schedule..."
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={applyCredit}
                    onChange={(e) => setApplyCredit(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#159B91]"
                  />
                  Apply ₹250.00 Customer Service Credit / Referral Discount
                </label>

                {firebaseUser && !workspace?.currentUser?.referredByCode && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Referral Code (Optional — unlocks referrer reward on completion)
                    </label>
                    <input
                      type="text"
                      value={referralCodeInput}
                      onChange={(e) => setReferralCodeInput(e.target.value)}
                      placeholder="e.g. KRN-MEERA8"
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs uppercase text-slate-900"
                    />
                  </div>
                )}

                {/* Itemised Invoice Breakdown */}
                {(() => {
                  const br = computeCheckoutBreakdown();
                  return (
                    <div className="rounded-xl border border-slate-200 bg-[#F7F9FB] p-3 text-xs">
                      <div className="flex justify-between py-0.5 text-slate-600">
                        <span>Service Fee</span>
                        <span className="font-mono tabular-nums">{formatPaise(br.service)}</span>
                      </div>
                      <div className="flex justify-between py-0.5 text-slate-600">
                        <span>Travel Fee</span>
                        <span className="font-mono tabular-nums">{formatPaise(br.travel)}</span>
                      </div>
                      <div className="flex justify-between py-0.5 text-slate-600">
                        <span>Platform Facilitation Fee</span>
                        <span className="font-mono tabular-nums">{formatPaise(br.platform)}</span>
                      </div>
                      <div className="flex justify-between py-0.5 text-slate-600">
                        <span>Applicable GST</span>
                        <span className="font-mono tabular-nums">{formatPaise(br.gst)}</span>
                      </div>
                      {br.discount > 0 && (
                        <div className="flex justify-between py-0.5 text-emerald-700">
                          <span>Service Credit Discount</span>
                          <span className="font-mono tabular-nums">-{formatPaise(br.discount)}</span>
                        </div>
                      )}
                      <div className="mt-1.5 flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-[#123B63]">
                        <span>Total Payable</span>
                        <span className="font-mono tabular-nums">{formatPaise(br.total)}</span>
                      </div>
                    </div>
                  );
                })()}

                {bookingError && <p className="text-xs text-red-700">{bookingError}</p>}

                <div className="flex items-center justify-between gap-3 border-t border-slate-200 pt-4">
                  <div className="flex items-center gap-1.5 text-xs text-slate-500">
                    <UserCheck className="h-4 w-4 text-[#159B91]" />
                    {firebaseUser
                      ? customerAcceptedAgreement
                        ? 'Agreement v1.1 signed'
                        : 'Agreement e-sign required next'
                      : 'Sign in with Google to book'}
                  </div>
                  <button
                    type="submit"
                    disabled={bookingSubmitting}
                    className="rounded-xl bg-[#123B63] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0f3152] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {!firebaseUser
                      ? 'Sign In & Continue'
                      : !customerAcceptedAgreement
                        ? 'Review Agreement & Book'
                        : bookingSubmitting
                          ? 'Processing...'
                          : 'Confirm Booking & Pay'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {showAgreementPrompt && customerAgreement && (
        <AgreementModal
          agreement={customerAgreement}
          onClose={() => setShowAgreementPrompt(false)}
          onAccepted={() => setShowAgreementPrompt(false)}
        />
      )}
    </div>
  );
};
