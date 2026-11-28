import React, { useEffect, useState } from 'react';
import {
  BriefcaseMedical,
  Building2,
  Compass,
  HeartHandshake,
  LocateFixed,
  MapPin,
  ShieldCheck,
  Siren,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { MarketplaceView } from './components/MarketplaceView.tsx';
import { CustomerFamilyView } from './components/CustomerFamilyView.tsx';
import { StaffDutyView } from './components/StaffDutyView.tsx';
import { PartnerPanelsView } from './components/PartnerPanelsView.tsx';
import { OperationsAdminView } from './components/OperationsAdminView.tsx';
import { EmergencySosDispatchModal } from './components/EmergencySosDispatchModal.tsx';
import { UpcomingVisitAlertBanner } from './components/UpcomingVisitAlertBanner.tsx';
import { SERVICE_AREAS, SUPPORTED_UI_LANGUAGES, type LanguageCode } from './types/karncare.ts';
import { checkDueMedicationAlerts, checkDueRefillAlerts } from './utils/medication-reminders.ts';

type AppSection = 'marketplace' | 'customer' | 'staff' | 'partners' | 'admin';

const AppShell: React.FC = () => {
  const {
    firebaseUser,
    loadingAuth,
    workspace,
    language,
    setLanguage,
    selectedServiceArea,
    detectedServiceArea,
    detectedDistanceKm,
    withinServiceHub,
    geoStatus,
    isManualLocationOverride,
    selectServiceArea,
    detectUserLocation,
    signInWithGoogle,
    logout,
    apiFetch,
    refreshWorkspace,
    errorBanner,
    clearError,
  } = useAuth();

  const [section, setSection] = useState<AppSection>('marketplace');
  const [emergencySosOpen, setEmergencySosOpen] = useState(false);
  const [mobileInput, setMobileInput] = useState('');
  const [mobileOtp, setMobileOtp] = useState('');
  const [otpSent, setOtpSent] = useState<string | null>(null);
  const [verifyingMobile, setVerifyingMobile] = useState(false);

  // Global background scheduler for daily prescription-linked medication browser alerts
  useEffect(() => {
    if (!firebaseUser || !workspace?.medicationReminders?.length) return;
    const prescriptionTitleById = new Map(
      (workspace.medicalRecords || [])
        .filter((r) => r.recordType === 'prescription')
        .map((r) => [r.id, r.title])
    );
    const patientNameById = new Map(
      (workspace.patients || []).map((p) => [p.id, p.patientName])
    );

    const runCheck = () => {
      checkDueMedicationAlerts({
        reminders: workspace.medicationReminders,
        prescriptionTitleById,
        patientNameById,
      });
      checkDueRefillAlerts({
        reminders: workspace.medicationReminders,
        prescriptionTitleById,
        patientNameById,
      });
    };

    runCheck();
    const timer = window.setInterval(runCheck, 20_000);
    return () => window.clearInterval(timer);
  }, [firebaseUser, workspace?.medicationReminders, workspace?.medicalRecords, workspace?.patients]);

  const handleLanguageChange = async (lang: LanguageCode) => {
    setLanguage(lang);
    if (firebaseUser) {
      try {
        await apiFetch('/api/v1/auth/profile', {
          method: 'POST',
          body: JSON.stringify({ preferredLanguage: lang }),
        });
        await refreshWorkspace();
      } catch {
        // Local UI language still updates cleanly
      }
    }
  };

  const handleVerifyMobile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mobileInput.trim() || mobileOtp.trim().length !== 6) return;
    setVerifyingMobile(true);
    try {
      await apiFetch('/api/v1/auth/profile', {
        method: 'POST',
        body: JSON.stringify({ mobile: mobileInput.trim(), verifyOtp: mobileOtp.trim() }),
      });
      setOtpSent(null);
      await refreshWorkspace();
    } finally {
      setVerifyingMobile(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F9FB] text-slate-900">
      {/* Strict 3-Zone Top Bar Contract — Navy Blue & Teal */}
      <header className="sticky top-0 z-40 border-b border-[#159B91]/30 bg-[#123B63] text-white shadow-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:h-16 sm:gap-8 sm:px-6">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setSection('marketplace')}
            className="font-display text-lg font-bold tracking-tight text-white hover:text-[#D9B66F] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#159B91] sm:text-xl"
          >
            KARNCARE
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav
            aria-label="Primary desktop navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-200"
          >
            {(
              [
                { id: 'marketplace', label: 'Marketplace' },
                { id: 'customer', label: 'My Care' },
                { id: 'staff', label: 'Staff Duty' },
                { id: 'partners', label: 'Partners' },
                { id: 'admin', label: 'Operations & Admin' },
              ] as const
            ).map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => setSection(nav.id)}
                aria-current={section === nav.id ? 'page' : undefined}
                className={`whitespace-nowrap shrink-0 border-b-2 pb-1 pt-1 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#159B91] ${
                  section === nav.id
                    ? 'border-[#159B91] font-semibold text-white'
                    : 'border-transparent text-slate-200/90 hover:border-[#159B91]/50 hover:text-white'
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            {loadingAuth ? (
              <span className="text-xs text-slate-300 whitespace-nowrap shrink-0">Checking session...</span>
            ) : firebaseUser ? (
              <button
                type="button"
                onClick={logout}
                className="min-h-[40px] rounded-xl border border-[#159B91]/60 bg-[#0d2d4d] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#159B91]/20 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#159B91]"
              >
                Sign Out ({workspace?.currentUser.karncareId || 'Signed In'})
              </button>
            ) : (
              <button
                type="button"
                onClick={signInWithGoogle}
                className="min-h-[40px] rounded-xl bg-[#159B91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] shadow-sm whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Location, Language & SOS Utility Bar */}
      <div className="border-b border-[#123B63]/10 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 text-xs sm:px-6">
          <div className="flex flex-wrap items-center gap-2 text-slate-600 sm:gap-2.5">
            <div className="flex items-center gap-1.5 font-semibold text-[#123B63] whitespace-nowrap">
              <MapPin className="h-4 w-4 text-[#159B91] shrink-0" />
              <span>Care Location:</span>
            </div>

            <select
              aria-label="Current care city or service area"
              value={selectedServiceArea.id}
              onChange={(e) => selectServiceArea(e.target.value)}
              className="min-h-[36px] rounded-xl border border-[#123B63]/20 bg-[#F7F9FB] px-3 py-1.5 text-xs font-semibold text-[#123B63] focus:border-[#159B91] focus:bg-white focus:outline-none"
            >
              {SERVICE_AREAS.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.label} ({area.state})
                </option>
              ))}
            </select>

            <span className="hidden sm:inline text-slate-500 whitespace-nowrap">
              {isManualLocationOverride
                ? detectedServiceArea && detectedServiceArea.id !== selectedServiceArea.id
                  ? `Manual Override (GPS: ${detectedServiceArea.label})`
                  : 'Manual Override'
                : geoStatus === 'detecting'
                  ? 'Detecting browser GPS...'
                  : geoStatus === 'detected'
                    ? withinServiceHub
                      ? `GPS Detected (${detectedDistanceKm ?? 0} km)`
                      : `Nearest Hub to GPS (${detectedDistanceKm ?? 0} km)`
                    : geoStatus === 'denied'
                      ? 'GPS Declined · Default Hub'
                      : 'Default Service Hub'}
            </span>

            <button
              type="button"
              onClick={() => detectUserLocation(true)}
              disabled={geoStatus === 'detecting'}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-[#159B91]/35 bg-[#159B91]/5 px-3 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-[#159B91]/15 hover:border-[#159B91] disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors"
              title="Detect current city or service area via browser GPS"
            >
              <LocateFixed className="h-3.5 w-3.5 text-[#159B91]" />
              {geoStatus === 'detecting' ? 'Locating...' : isManualLocationOverride ? 'Use GPS' : 'Refresh GPS'}
            </button>

            <span aria-hidden="true" className="hidden xl:inline text-slate-300">
              |
            </span>
            <span className="hidden xl:inline text-slate-500">
              Operating Partner: Lavikarnshika Home Nursing Services LLP
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <div className="flex items-center gap-2">
              <span className="hidden sm:inline text-slate-500">Language:</span>
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl border border-[#123B63]/15 bg-[#F7F9FB] p-0.5">
                {SUPPORTED_UI_LANGUAGES.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => handleLanguageChange(lang.code)}
                    title={lang.englishName}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      language === lang.code
                        ? 'bg-[#123B63] text-white shadow-sm'
                        : 'text-[#123B63]/75 hover:bg-white hover:text-[#0F766E]'
                    }`}
                  >
                    {lang.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setEmergencySosOpen(true)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-red-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 whitespace-nowrap shrink-0 transition-colors"
              title="Trigger instant ambulance dispatch or notify nearby emergency responders based on your geo-location"
            >
              <Siren className="h-3.5 w-3.5 shrink-0" />
              Emergency SOS
            </button>
          </div>
        </div>
      </div>

      {/* 2-Hour Pre-Visit Reminder Banner & Local Browser Notifications */}
      <UpcomingVisitAlertBanner
        onOpenScheduleView={(role) => {
          if (role === 'staff') setSection('staff');
          else if (role === 'operations' || role === 'super_admin') setSection('admin');
          else setSection('customer');
        }}
      />

      {/* Inline Mobile OTP Verification Prompt for Newly Signed-In Users */}
      {firebaseUser && workspace && !workspace.currentUser.mobileVerified && (
        <div className="border-b border-amber-200 bg-amber-50">
          <form
            onSubmit={handleVerifyMobile}
            className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-6 py-2.5 text-xs"
          >
            <span className="font-medium text-amber-900">
              Complete Mobile OTP Verification for your account ({workspace.currentUser.karncareId}):
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="tel"
                required
                placeholder="+91 98450 00000"
                value={mobileInput}
                onChange={(e) => setMobileInput(e.target.value)}
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => {
                  const code = String(Math.floor(100000 + Math.random() * 899999));
                  setOtpSent(code);
                  setMobileOtp(code);
                }}
                className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900"
              >
                Send OTP
              </button>
              <input
                type="text"
                maxLength={6}
                required
                placeholder="6-digit OTP"
                value={mobileOtp}
                onChange={(e) => setMobileOtp(e.target.value)}
                className="w-28 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 font-mono text-xs tabular-nums"
              />
              {otpSent && <span className="font-mono text-amber-900">OTP: {otpSent}</span>}
              <button
                type="submit"
                disabled={verifyingMobile}
                className="rounded-xl bg-[#123B63] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0F766E] transition-colors disabled:opacity-50"
              >
                Verify Mobile
              </button>
            </div>
          </form>
        </div>
      )}

      {errorBanner && (
        <div className="mx-auto mt-4 w-full max-w-7xl px-6">
          <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900">
            <span>{errorBanner}</span>
            <button type="button" onClick={clearError} className="font-medium underline">
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 pb-20 md:pb-8">
        {section === 'marketplace' && (
          <MarketplaceView onNavigatePortal={() => setSection('customer')} />
        )}
        {section === 'customer' && <CustomerFamilyView />}
        {section === 'staff' && <StaffDutyView />}
        {section === 'partners' && <PartnerPanelsView />}
        {section === 'admin' && <OperationsAdminView />}
      </main>

      {/* Clean Editorial Footer */}
      <footer className="mt-8 border-t border-[#123B63]/15 bg-white pb-24 md:pb-0">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-xs text-slate-500 sm:px-6">
          <div className="font-semibold text-[#123B63]">KARNCARE Healthcare Marketplace · Bengaluru, Karnataka, India</div>
          <div>Emergency India Helpline: 112 · Ambulance: 108 · GSTIN 29AAKCK4829L1Z5</div>
        </div>
      </footer>

      {/* Mobile Bottom Navigation Bar — Navy Blue & Teal */}
      <nav
        aria-label="Mobile app navigation"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#159B91]/35 bg-[#123B63]/98 text-white shadow-[0_-6px_24px_rgba(18,59,99,0.2)] backdrop-blur-md pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="grid h-16 grid-cols-5 items-center">
          {(
            [
              { id: 'marketplace', label: 'Explore', icon: Compass },
              { id: 'customer', label: 'My Care', icon: HeartHandshake },
              { id: 'staff', label: 'Staff', icon: BriefcaseMedical },
              { id: 'partners', label: 'Partners', icon: Building2 },
              { id: 'admin', label: 'Ops', icon: ShieldCheck },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 text-[10px] tracking-tight transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#159B91] ${
                  active ? 'font-semibold text-white' : 'font-medium text-slate-300 hover:text-white'
                }`}
              >
                <span
                  className={`flex h-7 w-11 items-center justify-center rounded-xl transition-colors ${
                    active ? 'bg-[#159B91] text-white shadow-sm' : 'text-slate-300'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {emergencySosOpen && (
        <EmergencySosDispatchModal onClose={() => setEmergencySosOpen(false)} />
      )}
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
