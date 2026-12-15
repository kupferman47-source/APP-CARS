/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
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
  VehiclePhoto,
  VehicleStatus,
} from './types';
import { Header, VerifiedSeal } from './components/Header';
import { StorefrontView } from './components/StorefrontView';
import { VehicleDetailModal } from './components/VehicleDetailModal';
import { SellerIntakeView } from './components/SellerIntakeView';
import { FinancingView } from './components/FinancingView';
import { BrokerPanelView } from './components/BrokerPanelView';
import { downloadBrokerVCard } from './utils/formatters';
import {
  loadCloudVehicles,
  saveVehiclesToCloudBatch,
  saveSingleVehicleToCloud,
  deleteVehicleFromCloud,
  subscribeToCloudVehicles,
  loadCloudLeads,
  saveLeadToCloud,
  batchSaveLeadsToCloud,
  subscribeToCloudLeads,
  loadCloudProspects,
  saveProspectToCloud,
  batchSaveProspectsToCloud,
  subscribeToCloudProspects,
  loadCloudProfile,
  saveProfileToCloud,
} from './utils/firebaseSync';

const STORAGE_KEYS = {
  vehicles: 'paraiso_to_vehicles_v36',
  leads: 'paraiso_to_leads_v4',
  prospects: 'paraiso_to_prospects_v4',
  profile: 'paraiso_to_profile_v9',
};

const IDB_SENTINEL = '"__IDB_OVERFLOW__"';
const IDB_NAME = 'paraiso_to_stock_db';
const IDB_STORE = 'kv';

function openStockIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveVehiclesToIdb(vehicles: Vehicle[]): Promise<void> {
  const db = await openStockIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(vehicles, STORAGE_KEYS.vehicles);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function loadVehiclesFromIdb(): Promise<Vehicle[] | null> {
  const db = await openStockIdb();
  const result = await new Promise<Vehicle[] | null>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(STORAGE_KEYS.vehicles);
    req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as Vehicle[]) : null);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return result;
}

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw || raw === IDB_SENTINEL) return fallback;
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

  const hasMutatedVehiclesRef = useRef(false);
  const isHydratingIdbRef = useRef<boolean>((() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.vehicles) === IDB_SENTINEL;
    } catch {
      return false;
    }
  })());

  useEffect(() => {
    if (!isHydratingIdbRef.current) return;
    loadVehiclesFromIdb()
      .then((saved) => {
        if (saved && saved.length > 0 && !hasMutatedVehiclesRef.current) {
          setVehicles(saved);
        }
      })
      .catch(() => {
        // Keep initial vehicles if IDB unavailable
      })
      .finally(() => {
        isHydratingIdbRef.current = false;
      });
  }, []);

  useEffect(() => {
    if (isHydratingIdbRef.current) return;
    try {
      localStorage.setItem(STORAGE_KEYS.vehicles, JSON.stringify(vehicles));
    } catch {
      // If payload exceeds localStorage quota (e.g., large ZIP import), persist in IndexedDB
      saveVehiclesToIdb(vehicles)
        .then(() => {
          try {
            localStorage.removeItem(STORAGE_KEYS.vehicles);
            localStorage.setItem(STORAGE_KEYS.vehicles, IDB_SENTINEL);
          } catch {
            // Ignore sentinel error
          }
        })
        .catch(() => {
          // Ignore storage quota errors
        });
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

  // Cloud Firestore Sync across devices (Phone, Tablet, Desktop, Vercel)
  const isSyncingFromCloudRef = useRef(false);

  useEffect(() => {
    // 1. Load Vehicles from Cloud
    loadCloudVehicles().then((cloudVehicles) => {
      if (cloudVehicles && cloudVehicles.length > 0) {
        setVehicles((prev) => {
          const map = new Map<string, Vehicle>();
          for (const v of cloudVehicles) map.set(v.id, v);
          for (const v of prev) {
            if (!map.has(v.id)) {
              map.set(v.id, v);
            }
          }
          const merged = Array.from(map.values());
          if (merged.length > cloudVehicles.length) {
            saveVehiclesToCloudBatch(merged);
          }
          return merged;
        });
      } else if (vehicles.length > 0) {
        saveVehiclesToCloudBatch(vehicles);
      }
    });

    // 2. Subscribe to real-time changes
    const unsubVehicles = subscribeToCloudVehicles((cloudVehicles) => {
      if (cloudVehicles && cloudVehicles.length > 0 && !isSyncingFromCloudRef.current) {
        isSyncingFromCloudRef.current = true;
        setVehicles((prev) => {
          const map = new Map<string, Vehicle>();
          for (const v of cloudVehicles) map.set(v.id, v);
          for (const v of prev) {
            if (!map.has(v.id)) {
              map.set(v.id, v);
            }
          }
          return Array.from(map.values());
        });
        setTimeout(() => {
          isSyncingFromCloudRef.current = false;
        }, 500);
      }
    });

    // 3. Leads, Prospects and Profile
    loadCloudLeads().then((cloudLeads) => {
      if (cloudLeads && cloudLeads.length > 0) setLeads(cloudLeads);
      else if (INITIAL_LEADS.length > 0) batchSaveLeadsToCloud(INITIAL_LEADS);
    });
    const unsubLeads = subscribeToCloudLeads((cloudLeads) => {
      if (cloudLeads && cloudLeads.length > 0) setLeads(cloudLeads);
    });

    loadCloudProspects().then((cloudProspects) => {
      if (cloudProspects && cloudProspects.length > 0) setProspects(cloudProspects);
      else if (INITIAL_PROSPECTS.length > 0) batchSaveProspectsToCloud(INITIAL_PROSPECTS);
    });
    const unsubProspects = subscribeToCloudProspects((cloudProspects) => {
      if (cloudProspects && cloudProspects.length > 0) setProspects(cloudProspects);
    });

    loadCloudProfile().then((prof) => {
      if (prof) setProfile(prof);
      else saveProfileToCloud(profile);
    });

    return () => {
      unsubVehicles();
      unsubLeads();
      unsubProspects();
    };
  }, []);

  // Auto-open a specific vehicle when someone visits a shared ?veiculo=<id> link
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const sharedId = params.get('veiculo');
      if (!sharedId) return;
      const found = vehicles.find((v) => v.id === sharedId && v.status === 'published');
      if (found) {
        setSelectedVehicle(found);
      }
    } catch {
      // Ignore URL parsing errors
    }
    // Run only once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleNavigate = (section: AppSection) => {
    setActiveSection(section);
  };

  const handleSelectVehicle = (vehicle: Vehicle | null) => {
    setSelectedVehicle(vehicle);
    try {
      const url = new URL(window.location.href);
      if (vehicle) {
        url.searchParams.set('veiculo', vehicle.id);
      } else {
        url.searchParams.delete('veiculo');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history API restrictions
    }
  };

  const todayISO = () => new Date().toISOString().slice(0, 10);

  const handleSellerSubmitVehicle = (
    input: Omit<Vehicle, 'id' | 'createdAt' | 'status'>
  ) => {
    hasMutatedVehiclesRef.current = true;
    const newVehicle: Vehicle = {
      ...input,
      listingPrice: Math.max(0, input.listingPrice),
      id: `veh-${Date.now()}`,
      status: 'pending',
      createdAt: todayISO(),
    };
    setVehicles((prev) => [newVehicle, ...prev]);
    saveSingleVehicleToCloud(newVehicle);
  };

  const handleBrokerAddVehicle = (
    input: Omit<Vehicle, 'id' | 'createdAt' | 'status'>
  ) => {
    hasMutatedVehiclesRef.current = true;
    const newVehicle: Vehicle = {
      ...input,
      listingPrice: Math.max(0, input.listingPrice),
      id: `veh-${Date.now()}`,
      status: 'published',
      createdAt: todayISO(),
    };
    setVehicles((prev) => [newVehicle, ...prev]);
    saveSingleVehicleToCloud(newVehicle);
  };

  const handleImportVehicles = async (
    importedVehicles: Vehicle[],
    options?: { replacePhotosOnExisting?: boolean }
  ): Promise<{ addedCount: number; updatedPhotosCount: number; skippedDuplicates: number }> => {
    const replacePhotosOnExisting = Boolean(options?.replacePhotosOnExisting);
    const existingIdsSnapshot = new Set(vehicles.map((v) => v.id));
    let addedCount = 0;
    let updatedPhotosCount = 0;
    let skippedDuplicates = 0;

    for (const item of importedVehicles) {
      if (existingIdsSnapshot.has(item.id)) {
        if (replacePhotosOnExisting && ((item.photos && item.photos.length > 0) || item.imageUrl)) {
          updatedPhotosCount += 1;
        } else {
          skippedDuplicates += 1;
        }
      } else {
        existingIdsSnapshot.add(item.id);
        addedCount += 1;
      }
    }

    let finalVehiclesToSave: Vehicle[] = [];
    setVehicles((prev) => {
      const incomingById = new Map<string, Vehicle>();
      for (const item of importedVehicles) {
        if (!incomingById.has(item.id)) {
          incomingById.set(item.id, item);
        }
      }

      const existingIds = new Set(prev.map((v) => v.id));
      const updatedPrev = replacePhotosOnExisting
        ? prev.map((existing) => {
            const match = incomingById.get(existing.id);
            if (!match || (!(match.photos && match.photos.length > 0) && !match.imageUrl)) {
              return existing;
            }
            return {
              ...existing,
              photos: match.photos && match.photos.length > 0 ? match.photos : existing.photos,
              imageUrl: match.photos?.[0]?.dataUrl || match.imageUrl || existing.imageUrl,
            };
          })
        : prev;

      const uniqueIncoming: Vehicle[] = [];
      for (const item of importedVehicles) {
        if (existingIds.has(item.id)) continue;
        existingIds.add(item.id);
        uniqueIncoming.push(item);
      }
      const result = uniqueIncoming.length === 0 ? updatedPrev : [...uniqueIncoming, ...updatedPrev];
      finalVehiclesToSave = result;
      return result;
    });

    if (finalVehiclesToSave.length > 0) {
      saveVehiclesToCloudBatch(finalVehiclesToSave);
    }

    return { addedCount, updatedPhotosCount, skippedDuplicates };
  };

  const handleUpdateVehicleStatus = (id: string, status: VehicleStatus) => {
    setVehicles((prev) => {
      const updated = prev.map((v) => (v.id === id ? { ...v, status } : v));
      const target = updated.find((v) => v.id === id);
      if (target) saveSingleVehicleToCloud(target);
      return updated;
    });
  };

  const handleDeleteVehicle = (id: string) => {
    hasMutatedVehiclesRef.current = true;
    setVehicles((prev) => prev.filter((v) => v.id !== id));
    setSelectedVehicle((prev) => (prev && prev.id === id ? null : prev));
    deleteVehicleFromCloud(id);
  };

  const handleUpdateVehicleCommission = (
    id: string,
    commissionType: CommissionType,
    commissionValue: number,
    fipePrice: number,
    listingPrice: number,
    licensePlate?: string,
    details?: {
      brand?: string;
      model?: string;
      version?: string;
      year?: number;
      highlights?: string[];
    }
  ) => {
    hasMutatedVehiclesRef.current = true;
    const applyPatch = (v: Vehicle): Vehicle => ({
      ...v,
      brand: details?.brand?.trim() ? details.brand.trim() : v.brand,
      model: details?.model?.trim() ? details.model.trim() : v.model,
      version: details?.version !== undefined ? details.version.trim() : v.version,
      year:
        details?.year !== undefined && Number.isFinite(details.year) && details.year >= 1940
          ? Math.round(details.year)
          : v.year,
      highlights: details?.highlights !== undefined ? details.highlights : v.highlights,
      commissionType,
      commissionValue,
      fipePrice,
      listingPrice: Math.max(0, listingPrice),
      licensePlate:
        licensePlate !== undefined
          ? licensePlate.trim().toUpperCase() || undefined
          : v.licensePlate,
    });

    setVehicles((prev) => {
      const updated = prev.map((v) => (v.id === id ? applyPatch(v) : v));
      const target = updated.find((v) => v.id === id);
      if (target) saveSingleVehicleToCloud(target);
      return updated;
    });
    setSelectedVehicle((prev) => (prev && prev.id === id ? applyPatch(prev) : prev));
  };

  const handleUpdateVehiclePhotos = (id: string, photos: VehiclePhoto[]) => {
    hasMutatedVehiclesRef.current = true;
    const firstValidPhoto = photos.find((p) => Boolean(p.dataUrl?.trim())) ?? photos[0];
    const nextImageUrl = firstValidPhoto ? firstValidPhoto.dataUrl : '';
    setVehicles((prev) => {
      const updated = prev.map((v) => {
        if (v.id !== id) return v;
        return {
          ...v,
          photos,
          imageUrl: nextImageUrl,
        };
      });
      const target = updated.find((v) => v.id === id);
      if (target) saveSingleVehicleToCloud(target);
      return updated;
    });
    setSelectedVehicle((prev) =>
      prev && prev.id === id ? { ...prev, photos, imageUrl: nextImageUrl } : prev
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
    saveLeadToCloud(newLead);
  };

  const handleUpdateLeadStage = (id: string, stage: LeadStage) => {
    setLeads((prev) => {
      const updated = prev.map((lead) => (lead.id === id ? { ...lead, stage } : lead));
      const target = updated.find((l) => l.id === id);
      if (target) saveLeadToCloud(target);
      return updated;
    });
  };

  const handleUpdateLeadApproval = (
    id: string,
    approvedBank: string,
    approvedInstallment: number
  ) => {
    setLeads((prev) => {
      const updated = prev.map((lead) =>
        lead.id === id
          ? {
              ...lead,
              approvedBank: approvedBank || undefined,
              approvedInstallment: approvedInstallment > 0 ? approvedInstallment : undefined,
              stage: approvedInstallment > 0 && lead.stage === 'novo' ? 'aprovado' : lead.stage,
            }
          : lead
      );
      const target = updated.find((l) => l.id === id);
      if (target) saveLeadToCloud(target);
      return updated;
    });
  };

  const handleAddProspect = (
    input: Omit<SellerProspect, 'id' | 'createdAt'>
  ) => {
    const newProspect: SellerProspect = {
      ...input,
      id: `prospect-${Date.now()}`,
      createdAt: todayISO(),
    };
    setProspects((prev) => [newProspect, ...prev]);
    saveProspectToCloud(newProspect);
  };

  const handleUpdateProspectStatus = (id: string, status: ProspectStatus) => {
    setProspects((prev) => {
      const updated = prev.map((p) => (p.id === id ? { ...p, status } : p));
      const target = updated.find((p) => p.id === id);
      if (target) saveProspectToCloud(target);
      return updated;
    });
  };

  const handleUpdateProfile = (newProfile: BrokerProfile) => {
    setProfile(newProfile);
    saveProfileToCloud(newProfile);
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
    saveVehiclesToIdb(INITIAL_VEHICLES).catch(() => {
      // Ignore IDB errors
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      <Header
        brandName={profile.brandName}
        activeSection={activeSection}
        onNavigate={handleNavigate}
      />

      <main className="flex-1">
        {activeSection === 'vitrine' && (
          <StorefrontView
            vehicles={vehicles}
            profile={profile}
            onSelectVehicle={handleSelectVehicle}
            onNavigate={handleNavigate}
          />
        )}

        {activeSection === 'vender' && (
          <SellerIntakeView
            profile={profile}
            onSubmitVehicle={handleSellerSubmitVehicle}
            onNavigate={handleNavigate}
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
            onUpdateVehiclePhotos={handleUpdateVehiclePhotos}
            onDeleteVehicle={handleDeleteVehicle}
            onPreviewVehicle={(v) => handleSelectVehicle(v)}
            onAddVehicleManually={handleBrokerAddVehicle}
            onImportVehicles={handleImportVehicles}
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
      <footer className="bg-white border-t border-slate-200 mt-auto pb-24 md:pb-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-5 text-xs text-slate-500">
          <div>
            <p className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-slate-900">
              <span>{profile.brandName}</span>
              <VerifiedSeal className="w-4 h-4" />
            </p>
            <p className="mt-0.5 text-slate-600">
              {profile.tagline}
            </p>
            <p className="mt-0.5">
              {profile.city} · WhatsApp {profile.whatsappNumber}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="button"
              onClick={() => downloadBrokerVCard(profile)}
              className="font-semibold text-blue-700 hover:text-blue-800 transition-colors cursor-pointer"
            >
              Salvar nosso contato (.vcf)
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('vitrine')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Vitrine
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('vender')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Vender meu veículo
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('financiamento')}
              className="hover:text-slate-900 transition-colors cursor-pointer"
            >
              Financiamento
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('painel')}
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
        onClose={() => handleSelectVehicle(null)}
        onCreateLead={handleCreateLead}
      />
    </div>
  );
}
