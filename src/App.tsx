/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import {
  INITIAL_BROKER_PROFILE,
  INITIAL_LEADS,
  INITIAL_PROSPECTS,
  INITIAL_VEHICLES,
} from './data/initialData';
import type {
  AppSection,
  BrokerProfile,
  BuyerLead,
  CommissionType,
  LeadStage,
  ProspectStatus,
  SellerProspect,
  Vehicle,
  VehicleStatus,
} from './types';
import { Header } from './components/Header';
import { StorefrontView } from './components/StorefrontView';
import { VehicleDetailModal } from './components/VehicleDetailModal';
import { SellerIntakeView } from './components/SellerIntakeView';
import { FinancingView } from './components/FinancingView';
import { BrokerPanelView } from './components/BrokerPanelView';
import { downloadBrokerVCard } from './utils/formatters';

const STORAGE_KEYS = {
  vehicles: 'paraiso_to_vehicles_v7',
  leads: 'paraiso_to_leads_v3',
  prospects: 'paraiso_to_prospects_v3',
  profile: 'paraiso_to_profile_v8',
};

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeSection, setActiveSection] = useState<AppSection>('vitrine');
  const [selectedVehicle, setSelectedVehicle] = useState<Vehicle | null>(null);

  const [profile, setProfile] = useState<BrokerProfile>(() =>
    loadFromStorage(STORAGE_KEYS.profile, INITIAL_BROKER_PROFILE)
  );
  const [vehicles, setVehicles] = useState<Vehicle[]>(() =>
    loadFromStorage(STORAGE_KEYS.vehicles, INITIAL_VEHICLES)
  );
  const [leads, setLeads] = useState<BuyerLead[]>(() =>
    loadFromStorage(STORAGE_KEYS.leads, INITIAL_LEADS)
  );
  const [prospects, setProspects] = useState<SellerProspect[]>(() =>
    loadFromStorage(STORAGE_KEYS.prospects, INITIAL_PROSPECTS)
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.profile, JSON.stringify(profile));
    } catch {
      // Ignore storage quota errors
    }
  }, [profile]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.vehicles, JSON.stringify(vehicles));
    } catch {
      // Ignore storage quota errors
    }
  }, [vehicles]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.leads, JSON.stringify(leads));
    } catch {
      // Ignore storage quota errors
    }
  }, [leads]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.prospects, JSON.stringify(prospects));
    } catch {
      // Ignore storage quota errors
    }
  }, [prospects]);

  const todayISO = () => new Date().toISOString().slice(0, 10);

  const handleSellerSubmitVehicle = (
    input: Omit<Vehicle, 'id' | 'createdAt' | 'status'>
  ) => {
    const newVehicle: Vehicle = {
      ...input,
      listingPrice: Math.max(0, input.listingPrice),
      id: `veh-${Date.now()}`,
      status: 'pending',
      createdAt: todayISO(),
    };
    setVehicles((prev) => [newVehicle, ...prev]);
  };

  const handleBrokerAddVehicle = (
    input: Omit<Vehicle, 'id' | 'createdAt' | 'status'>
  ) => {
    const newVehicle: Vehicle = {
      ...input,
      listingPrice: Math.max(0, input.listingPrice),
      id: `veh-${Date.now()}`,
      status: 'published',
      createdAt: todayISO(),
    };
    setVehicles((prev) => [newVehicle, ...prev]);
  };

  const handleUpdateVehicleStatus = (id: string, status: VehicleStatus) => {
    setVehicles((prev) =>
      prev.map((v) => (v.id === id ? { ...v, status } : v))
    );
  };

  const handleUpdateVehicleCommission = (
    id: string,
    commissionType: CommissionType,
    commissionValue: number,
    fipePrice: number,
    listingPrice: number
  ) => {
    setVehicles((prev) =>
      prev.map((v) =>
        v.id === id
          ? {
              ...v,
              commissionType,
              commissionValue,
              fipePrice,
              listingPrice: Math.max(0, listingPrice),
            }
          : v
      )
    );
  };

  const handleCreateLead = (
    input: Omit<BuyerLead, 'id' | 'createdAt' | 'stage'>
  ) => {
    const newLead: BuyerLead = {
      ...input,
      id: `lead-${Date.now()}`,
      stage: 'novo',
      createdAt: todayISO(),
    };
    setLeads((prev) => [newLead, ...prev]);
  };

  const handleUpdateLeadStage = (id: string, stage: LeadStage) => {
    setLeads((prev) =>
      prev.map((lead) => (lead.id === id ? { ...lead, stage } : lead))
    );
  };

  const handleUpdateLeadApproval = (
    id: string,
    approvedBank: string,
    approvedInstallment: number
  ) => {
    setLeads((prev) =>
      prev.map((lead) =>
        lead.id === id
          ? {
              ...lead,
              approvedBank: approvedBank || undefined,
              approvedInstallment: approvedInstallment > 0 ? approvedInstallment : undefined,
              stage: approvedInstallment > 0 && lead.stage === 'novo' ? 'aprovado' : lead.stage,
            }
          : lead
      )
    );
  };

  const handleAddProspect = (
    input: Omit<SellerProspect, 'id' | 'createdAt'>
  ) => {
    const newProspect: SellerProspect = {
      ...input,
      id: `pros-${Date.now()}`,
      createdAt: todayISO(),
    };
    setProspects((prev) => [newProspect, ...prev]);
  };

  const handleUpdateProspectStatus = (id: string, status: ProspectStatus) => {
    setProspects((prev) =>
      prev.map((p) => (p.id === id ? { ...p, status } : p))
    );
  };

  const handleResetDemoData = () => {
    setProfile(INITIAL_BROKER_PROFILE);
    setVehicles(INITIAL_VEHICLES);
    setLeads(INITIAL_LEADS);
    setProspects(INITIAL_PROSPECTS);
    Object.values(STORAGE_KEYS).forEach((k) => {
      try {
        localStorage.removeItem(k);
      } catch {
        // Ignore storage errors
      }
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <Header
        brandName={profile.brandName}
        activeSection={activeSection}
        onNavigate={setActiveSection}
      />

      <main className="flex-1">
        {activeSection === 'vitrine' && (
          <StorefrontView
            vehicles={vehicles}
            profile={profile}
            onSelectVehicle={setSelectedVehicle}
            onNavigate={setActiveSection}
          />
        )}

        {activeSection === 'vender' && (
          <SellerIntakeView
            profile={profile}
            onSubmitVehicle={handleSellerSubmitVehicle}
            onNavigate={setActiveSection}
          />
        )}

        {activeSection === 'financiamento' && (
          <FinancingView
            vehicles={vehicles}
            profile={profile}
            onCreateLead={handleCreateLead}
          />
        )}

        {activeSection === 'painel' && (
          <BrokerPanelView
            vehicles={vehicles}
            leads={leads}
            prospects={prospects}
            profile={profile}
            onUpdateVehicleStatus={handleUpdateVehicleStatus}
            onUpdateVehicleCommission={handleUpdateVehicleCommission}
            onAddVehicleManually={handleBrokerAddVehicle}
            onUpdateLeadStage={handleUpdateLeadStage}
            onUpdateLeadApproval={handleUpdateLeadApproval}
            onAddProspect={handleAddProspect}
            onUpdateProspectStatus={handleUpdateProspectStatus}
            onUpdateProfile={setProfile}
            onResetDemoData={handleResetDemoData}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="bg-white border-t border-slate-200 mt-auto pb-20 md:pb-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div>
            <p className="font-display text-sm font-bold text-slate-900">
              {profile.brandName}
            </p>
            <p className="mt-0.5 text-slate-600">
              {profile.tagline}
            </p>
            <p className="mt-0.5">
              {profile.city} · WhatsApp {profile.whatsappNumber}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6">
            <button
              type="button"
              onClick={() => downloadBrokerVCard(profile)}
              className="font-semibold text-blue-700 hover:text-blue-800 transition-colors cursor-pointer"
            >
              Salvar nosso contato (.vcf)
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('vitrine')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Vitrine
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('vender')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Vender meu veículo
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('financiamento')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Financiamento
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('painel')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Painel do Corretor
            </button>
          </div>
        </div>
      </footer>

      <VehicleDetailModal
        vehicle={selectedVehicle}
        profile={profile}
        onClose={() => setSelectedVehicle(null)}
        onCreateLead={handleCreateLead}
      />
    </div>
  );
}
