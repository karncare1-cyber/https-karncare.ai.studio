import React, { useState } from 'react';
import { Building2, Pill, Stethoscope, Truck, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { STAFF_CATEGORY_LABELS, formatPaise } from '../types/karncare.ts';
import { AgreementModal } from './AgreementModal.tsx';

type PartnerTab = 'agency' | 'doctor_hospital' | 'pharmacy_vendor' | 'ambulance';

export const PartnerPanelsView: React.FC = () => {
  const { marketplace, workspace, firebaseUser, signInWithGoogle } = useAuth();
  const [tab, setTab] = useState<PartnerTab>('agency');
  const [showPartnerAgreement, setShowPartnerAgreement] = useState(false);

  const partnerAgreement = marketplace.agreements.find((a) => a.role === 'provider');

  const agencies = marketplace.providers.filter((p) => p.providerType === 'agency');
  const doctorsHospitals = marketplace.providers.filter((p) =>
    ['doctor', 'hospital', 'clinic'].includes(p.providerType)
  );
  const vendors = marketplace.providers.filter((p) =>
    ['pharmacy', 'equipment_vendor'].includes(p.providerType)
  );
  const ambulances = marketplace.providers.filter((p) => p.providerType === 'ambulance');

  const vendorCommissions =
    workspace?.ledgerEntries.filter((l) => l.ledgerType === 'vendor_commission') || [];
  const providerSettlements =
    workspace?.ledgerEntries.filter((l) => l.ledgerType === 'provider_settlement') || [];

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#123B63]/15 pb-4">
        <div>
          <div className="text-xs font-semibold text-[#0F766E]">
            Multi-Provider Open Marketplace · Independent Partner Portals
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-[#123B63]">
            Agencies, Doctors, Hospitals, Vendors & Ambulance Panels
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {!firebaseUser && (
            <button
              type="button"
              onClick={signInWithGoogle}
              className="min-h-[40px] rounded-xl bg-[#159B91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0F766E] transition-colors whitespace-nowrap shrink-0"
            >
              Sign In to Sync Live Settlements
            </button>
          )}
          {partnerAgreement && (
            <button
              type="button"
              onClick={() => setShowPartnerAgreement(true)}
              className="min-h-[40px] rounded-xl border border-[#123B63]/20 bg-white px-4 py-2 text-xs font-semibold text-[#123B63] hover:border-[#159B91] hover:bg-[#F7F9FB] transition-colors whitespace-nowrap shrink-0"
            >
              Partner Marketplace Agreement {partnerAgreement.version}
            </button>
          )}
        </div>
      </div>

      {/* Partner Panel Selector */}
      <div
        role="tablist"
        aria-label="Partner panel categories"
        className="flex max-w-full items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-[#123B63]/15 bg-[#F7F9FB] p-1 w-full lg:w-fit"
      >
        {(
          [
            { id: 'agency', label: 'Nursing Agencies', icon: Users },
            { id: 'doctor_hospital', label: 'Doctors, Hospitals & Clinics', icon: Stethoscope },
            { id: 'pharmacy_vendor', label: 'Pharmacy & Equipment Vendors', icon: Pill },
            { id: 'ambulance', label: 'Ambulance Partners', icon: Truck },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#123B63] text-white shadow-sm'
                  : 'text-[#123B63]/80 hover:bg-white hover:text-[#0F766E]'
              }`}
            >
              <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#159B91]' : ''}`} />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 1. Nursing Agency Panel */}
      {tab === 'agency' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {agencies.map((ag) => {
              const agStaff = marketplace.staff.filter((s) => s.agencyId === ag.id);
              return (
                <div key={ag.id} className="rounded-xl border border-slate-200 bg-white p-6">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-mono text-xs text-teal-700">{ag.providerCode} · {ag.registrationNumber}</div>
                      <h2 className="mt-1 text-lg font-semibold text-slate-900">{ag.name}</h2>
                      <div className="mt-1 text-xs text-slate-600">
                        {ag.locality}, Bengaluru · {ag.licenceType}
                      </div>
                    </div>
                    <div className="text-right text-xs">
                      <div className="font-mono font-semibold text-slate-900">{agStaff.length} Roster Staff</div>
                      <div className="text-slate-500">Commission: {(ag.commissionRateBps / 100).toFixed(1)}%</div>
                    </div>
                  </div>
                  <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100 text-xs">
                    {agStaff.map((st) => (
                      <div key={st.id} className="flex items-center justify-between py-2.5">
                        <div>
                          <div className="font-medium text-slate-900">{st.fullName} ({st.staffCode})</div>
                          <div className="text-slate-500">
                            {STAFF_CATEGORY_LABELS[st.category]} · {st.serviceArea}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-mono tabular-nums text-slate-900">{formatPaise(st.shift24hPaise)} / 24h</div>
                          <div className="text-slate-500">{st.availabilityStatus.replace('_', ' ').toUpperCase()}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-base font-semibold text-slate-900">Agency Settlement Ledger (Authorised Partner Data Only)</h3>
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {providerSettlements.map((s) => (
                <div key={s.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-medium text-slate-900">{s.description}</div>
                    <div className="font-mono text-slate-500">{s.accountId} · {s.makerCheckerStatus.toUpperCase()}</div>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">{formatPaise(s.amountPaise)}</span>
                </div>
              ))}
              {providerSettlements.length === 0 && (
                <p className="py-4 text-slate-500">Sign in to inspect partner agency settlement records.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. Doctors, Hospitals & Clinics */}
      {tab === 'doctor_hospital' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {doctorsHospitals.map((dh) => (
            <div key={dh.id} className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="flex items-center gap-2 text-xs font-medium text-teal-700">
                <Building2 className="h-3.5 w-3.5" />
                {dh.providerType.toUpperCase()} · {dh.providerCode}
              </div>
              <h3 className="mt-1 text-base font-semibold text-slate-900">{dh.name}</h3>
              <p className="mt-1 text-xs text-slate-600">{dh.licenceType} · Reg {dh.registrationNumber}</p>
              <div className="mt-3 text-xs text-slate-700">
                <strong>Specialisations:</strong> {dh.specialties.join(' · ')}
              </div>
              <div className="mt-3 border-t border-slate-100 pt-3 flex items-center justify-between text-xs">
                <span className="text-slate-500">Consultation Base Rate</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">{formatPaise(dh.basePricePaise)}</span>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                Clinical decisions remain exclusively with KMC-registered medical practitioners.
              </p>
            </div>
          ))}
        </div>
      )}

      {/* 3. Pharmacy & Medical Equipment Vendors */}
      {tab === 'pharmacy_vendor' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {vendors.map((v) => (
              <div key={v.id} className="rounded-xl border border-slate-200 bg-white p-6">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-mono text-xs text-teal-700">{v.providerCode} · {v.registrationNumber}</div>
                    <h3 className="mt-1 text-lg font-semibold text-slate-900">{v.name}</h3>
                    <div className="text-xs text-slate-600">{v.licenceType} · {v.locality}</div>
                  </div>
                  <div className="text-right text-xs">
                    <div className="font-mono font-semibold text-slate-900">{(v.commissionRateBps / 100).toFixed(1)}% Commission</div>
                    <div className="text-slate-500">Licensed & GST Verified</div>
                  </div>
                </div>
                <div className="mt-4 divide-y divide-slate-100 border-t border-slate-100 text-xs">
                  {v.catalogItems.map((item) => (
                    <div key={item.sku} className="flex items-center justify-between py-2">
                      <div>
                        <div className="font-medium text-slate-900">{item.name}</div>
                        <div className="font-mono text-slate-500">
                          SKU {item.sku} · Stock: {item.stock} {item.requiresRx ? '· Prescription Required' : '· OTC'}
                        </div>
                      </div>
                      <span className="font-mono font-semibold tabular-nums text-slate-900">
                        {formatPaise(item.pricePaise)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="text-base font-semibold text-slate-900">Monthly Vendor Commission & Commercial Statement</h3>
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {vendorCommissions.map((vc) => (
                <div key={vc.id} className="flex items-center justify-between py-2.5">
                  <div>
                    <div className="font-medium text-slate-900">{vc.description}</div>
                    <div className="font-mono text-slate-500">
                      Vendor {vc.accountId} · Approval: {vc.makerCheckerStatus.toUpperCase()}
                    </div>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-slate-900">{formatPaise(vc.amountPaise)}</span>
                </div>
              ))}
              {vendorCommissions.length === 0 && (
                <p className="py-4 text-slate-500">Sign in to view vendor commission statements.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. Ambulance Partners */}
      {tab === 'ambulance' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {ambulances.map((amb) => (
            <div key={amb.id} className="rounded-xl border border-slate-200 bg-white p-6">
              <div className="font-mono text-xs text-teal-700">{amb.providerCode} · {amb.registrationNumber}</div>
              <h3 className="mt-1 text-lg font-semibold text-slate-900">{amb.name}</h3>
              <p className="mt-1 text-xs text-slate-600">{amb.licenceType} · Base {amb.locality}, Bengaluru</p>
              <div className="mt-3 text-xs text-slate-700">
                <strong>Capabilities:</strong> {amb.specialties.join(' · ')}
              </div>
              <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
                <span className="text-slate-500">Scheduled Medical Transport Base</span>
                <span className="font-mono font-semibold tabular-nums text-slate-900">{formatPaise(amb.basePricePaise)}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {showPartnerAgreement && partnerAgreement && (
        <AgreementModal
          agreement={partnerAgreement}
          onClose={() => setShowPartnerAgreement(false)}
          onAccepted={() => setShowPartnerAgreement(false)}
        />
      )}
    </div>
  );
};
