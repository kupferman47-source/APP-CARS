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
import { StandaloneCatalogView } from './components/StandaloneCatalogView';
import { VipWelcomeModal } from './components/VipLeadCapture';
import { downloadBrokerVCard } from './utils/formatters';
import { identifyCatalogPhotosVisually } from './utils/catalogPhotoVision';
import {
  loadCloudVehicles,
  loadVehicleGalleryFromCloud,
  saveVehiclesToCloudBatch,
  saveSingleVehicleToCloud,
  updateVehicleMetadataInCloud,
  deleteVehicleFromCloud,
  saveLeadToCloud,
  deleteLeadFromCloud,
  subscribeToCloudLeads,
  loadCloudProspects,
  saveProspectToCloud,
  loadCloudProfile,
  saveProfileToCloud,
  isFirestoreQuotaBlocked,
  CLOUD_PHOTO_QUALITY_VERSION,
  hasUpgradableLocalPhotos,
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

function normalizeVehicle(v: Vehicle): Vehicle {
  let photos = Array.isArray(v.photos)
    ? v.photos.filter((p) => p && typeof p.dataUrl === 'string' && p.dataUrl.length > 0)
    : [];
  const imageUrl =
    typeof v.imageUrl === 'string' && v.imageUrl.length > 0
      ? v.imageUrl
      : photos[0]?.dataUrl || '';
  if (photos.length === 0 && imageUrl) {
    photos = [
      {
        slotId: v.coverSlotId || 'capa-importada',
        label: v.coverLabel || 'Foto Principal (Capa)',
        dataUrl: imageUrl,
      },
    ];
  }
  return {
    ...v,
    imageUrl,
    photos,
    highlights: Array.isArray(v.highlights) ? v.highlights : [],
  };
}

function estimateVehiclesPayloadChars(list: Vehicle[]): number {
  let total = 64;
  for (const v of list) {
    total += 700 + (typeof v.imageUrl === 'string' ? v.imageUrl.length : 0);
    if (Array.isArray(v.photos)) {
      for (const p of v.photos) {
        total +=
          160 +
          (typeof p?.dataUrl === 'string' ? p.dataUrl.length : 0) +
          (typeof p?.originalDataUrl === 'string' ? p.originalDataUrl.length : 0);
      }
    }
    if (total > 3_200_000) return total;
  }
  return total;
}

function getVehiclePhotoRichnessScore(v: Vehicle): number {
  const photos = Array.isArray(v.photos) ? v.photos : [];
  let charSum = typeof v.imageUrl === 'string' ? v.imageUrl.length : 0;
  for (const p of photos) {
    charSum += typeof p?.dataUrl === 'string' ? p.dataUrl.length : 0;
  }
  return photos.length * 500_000 + charSum;
}

function mergeVehiclesPreservingGalleries(
  incomingList: Vehicle[],
  existingList: Vehicle[]
): Vehicle[] {
  const existingMap = new Map<string, Vehicle>();
  for (const item of existingList) {
    if (item?.id) existingMap.set(item.id, normalizeVehicle(item));
  }

  const mergedMap = new Map<string, Vehicle>();
  for (const rawIncoming of incomingList) {
    if (!rawIncoming?.id) continue;
    const incoming = normalizeVehicle(rawIncoming);
    const localMatch = existingMap.get(incoming.id);
    const cloudUpgradedPhotoQuality =
      localMatch &&
      (incoming.cloudPhotoQuality ?? 1) > (localMatch.cloudPhotoQuality ?? 1) &&
      (incoming.imageUrl?.length ?? 0) > (localMatch.imageUrl?.length ?? 0);

    if (cloudUpgradedPhotoQuality) {
      mergedMap.set(incoming.id, {
        ...incoming,
        cloudGalleryLoaded: false,
      });
    } else if (
      localMatch &&
      (localMatch.cloudGalleryLoaded ||
        getVehiclePhotoRichnessScore(localMatch) > getVehiclePhotoRichnessScore(incoming))
    ) {
      mergedMap.set(incoming.id, {
        ...incoming,
        photos: localMatch.photos,
        imageUrl: localMatch.imageUrl || incoming.imageUrl,
        cloudGalleryLoaded: localMatch.cloudGalleryLoaded ?? (localMatch.photos?.length ?? 0) > 1,
      });
    } else {
      mergedMap.set(incoming.id, incoming);
    }
  }

  for (const localItem of existingList) {
    if (localItem?.id && !mergedMap.has(localItem.id)) {
      mergedMap.set(localItem.id, normalizeVehicle(localItem));
    }
  }

  return Array.from(mergedMap.values());
}

function mergeLeadsPreservingLocal(
  incomingList: BuyerLead[],
  existingList: BuyerLead[],
  deletedIds: Set<string>
): BuyerLead[] {
  const byId = new Map<string, BuyerLead>();
  for (const item of existingList) {
    if (item?.id && !deletedIds.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  for (const item of incomingList) {
    if (item?.id && !deletedIds.has(item.id)) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    (b.capturedAt || b.createdAt || '').localeCompare(a.capturedAt || a.createdAt || '')
  );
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

function normalizeBrandProfile(prof: BrokerProfile): { profile: BrokerProfile; migrated: boolean } {
  const currentBrand = (prof.brandName || '').trim();
  const isLegacyBrand = !currentBrand || /^classificados\s+para[ií]so/i.test(currentBrand);
  const currentCity = (prof.city || '').trim();
  const isLegacyCity = !currentCity || /^para[ií]so\s+do\s+tocantins\s*-\s*to\s+e\s+regi[aã]o$/i.test(currentCity);

  if (!isLegacyBrand && !isLegacyCity) {
    return { profile: prof, migrated: false };
  }
  return {
    profile: {
      ...prof,
      brandName: isLegacyBrand ? INITIAL_BROKER_PROFILE.brandName : prof.brandName,
      city: isLegacyCity ? INITIAL_BROKER_PROFILE.city : prof.city,
    },
    migrated: true,
  };
}

function isExclusiveCatalogRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash.toLowerCase();
  return (
    path === '/catalogo' ||
    path.startsWith('/catalogo/') ||
    params.get('catalogo') === '1' ||
    params.has('catalogo') ||
    hash === '#catalogo'
  );
}

export default function App() {
  const [exclusiveCatalogMode] = useState<boolean>(() => isExclusiveCatalogRoute());
  const [activeSection, setActiveSection] = useState<AppSection>('vitrine');
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);

  const [profile, setProfile] = useState<BrokerProfile>(
    () => normalizeBrandProfile(loadFromStorage(STORAGE_KEYS.profile, INITIAL_BROKER_PROFILE)).profile
  );
  const [vehicles, setVehicles] = useState<Vehicle[]>(() =>
    loadFromStorage(STORAGE_KEYS.vehicles, INITIAL_VEHICLES).map(normalizeVehicle)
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

  const vehiclesRef = useRef<Vehicle[]>(vehicles);
  vehiclesRef.current = vehicles;
  const selectedVehicle = selectedVehicleId
    ? vehicles.find((v) => v.id === selectedVehicleId) ?? null
    : null;
  const hasMutatedVehiclesRef = useRef(false);
  const hasHydratedVehiclesRef = useRef(false);
  const cloudVehiclesLoadedRef = useRef(false);
  const isHydratingIdbRef = useRef<boolean>((() => {
    try {
      return localStorage.getItem(STORAGE_KEYS.vehicles) === IDB_SENTINEL;
    } catch {
      return false;
    }
  })());
  const loadingGalleriesRef = useRef<Map<string, Promise<Vehicle | null>>>(new Map());
  const openedSharedVehicleRef = useRef(false);
  const deletedLeadIdsRef = useRef<Set<string>>(new Set());

  const persistVehiclesLocally = (list: Vehicle[]) => {
    // Always store full stock in IndexedDB so mobile browsers (iOS Safari / Android Chrome)
    // keep all 100+ cars cached reliably even when localStorage overflows or clears.
    saveVehiclesToIdb(list).catch(() => {
      // Ignore IDB error
    });

    // Avoid RangeError / iOS Safari 5MB localStorage quota overflow
    if (estimateVehiclesPayloadChars(list) > 1_400_000) {
      try {
        localStorage.removeItem(STORAGE_KEYS.vehicles);
        localStorage.setItem(STORAGE_KEYS.vehicles, IDB_SENTINEL);
      } catch {
        // Ignore sentinel error
      }
      return;
    }

    try {
      localStorage.setItem(STORAGE_KEYS.vehicles, JSON.stringify(list));
    } catch {
      try {
        localStorage.removeItem(STORAGE_KEYS.vehicles);
        localStorage.setItem(STORAGE_KEYS.vehicles, IDB_SENTINEL);
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  useEffect(() => {
    if (isHydratingIdbRef.current || !hasHydratedVehiclesRef.current) return;
    persistVehiclesLocally(vehicles);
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
  const [pendingCloudSyncCount, setPendingCloudSyncCount] = useState(0);

  useEffect(() => {
    let active = true;
    let cloudFetchInFlight = false;

    const applyCloudVehicles = (cloudVehicles: Vehicle[], baseLocal: Vehicle[]) => {
      const cloudNormalized = cloudVehicles.map(normalizeVehicle);
      const cloudMap = new Map(cloudNormalized.map((v) => [v.id, v]));
      const merged = mergeVehiclesPreservingGalleries(cloudNormalized, baseLocal);

      cloudVehiclesLoadedRef.current = true;
      hasHydratedVehiclesRef.current = true;
      setVehicles(merged);

      const missingOrIncomplete = merged.filter((v) => {
        const inCloud = cloudMap.get(v.id);
        if (!inCloud) return true;
        const localPhotoCount = Math.min(10, Array.isArray(v.photos) ? v.photos.length : 0);
        const localHasFullGallery = localPhotoCount > 1;
        const confirmedCloudCount =
          typeof inCloud.cloudPhotoCount === 'number'
            ? inCloud.cloudPhotoCount
            : Array.isArray(inCloud.photos)
              ? inCloud.photos.length
              : 0;
        const cloudMissingFullGallery =
          (!inCloud.hasCloudGallery && (inCloud.photos?.length ?? 0) <= 1) ||
          (localHasFullGallery && confirmedCloudCount < localPhotoCount);
        const cloudNeedsQualityUpgrade =
          (inCloud.cloudPhotoQuality ?? 1) < CLOUD_PHOTO_QUALITY_VERSION &&
          hasUpgradableLocalPhotos(v);
        return (localHasFullGallery && cloudMissingFullGallery) || cloudNeedsQualityUpgrade;
      });

      setPendingCloudSyncCount(missingOrIncomplete.length);
    };

    async function fetchCloudVehiclesOnce(baseLocal: Vehicle[]) {
      if (cloudFetchInFlight || cloudVehiclesLoadedRef.current) return;
      cloudFetchInFlight = true;
      try {
        const cloudVehicles = await loadCloudVehicles();
        if (!active) return;
        const latestLocal =
          vehiclesRef.current.length > baseLocal.length ? vehiclesRef.current : baseLocal;
        if (cloudVehicles && cloudVehicles.length > 0) {
          applyCloudVehicles(cloudVehicles, latestLocal);
        } else {
          setPendingCloudSyncCount(latestLocal.length);
        }
      } catch {
        // Keep cached IDB / current list and allow retry on reconnect
      } finally {
        cloudFetchInFlight = false;
      }
    }

    async function bootstrapVehiclesSync() {
      // 1. Hydrate IndexedDB FIRST so cached 100+ stocks appear immediately on mobile & never revert to 17 demo cars
      let localList = vehiclesRef.current.map(normalizeVehicle);
      try {
        const idbSaved = await loadVehiclesFromIdb();
        if (idbSaved && idbSaved.length > 0 && !hasMutatedVehiclesRef.current) {
          const normalizedIdb = idbSaved.map(normalizeVehicle);
          if (isHydratingIdbRef.current || normalizedIdb.length >= localList.length) {
            localList = normalizedIdb;
            if (active) {
              hasHydratedVehiclesRef.current = true;
              setVehicles(localList);
            }
          }
        }
      } catch {
        // Keep current vehicles if IDB unavailable
      } finally {
        isHydratingIdbRef.current = false;
      }

      // 2. Fetch Cloud Firestore vehicles with automatic retry on transient mobile network glitches
      await fetchCloudVehiclesOnce(localList);

      if (active) {
        hasHydratedVehiclesRef.current = true;
      }
    }

    void bootstrapVehiclesSync();

    // If initial mobile cloud fetch failed (e.g., 4G drop or waking background tab), retry once when back online/visible
    const retryCloudIfNeeded = () => {
      if (!active || cloudVehiclesLoadedRef.current) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void fetchCloudVehiclesOnce(vehiclesRef.current);
    };

    window.addEventListener('online', retryCloudIfNeeded);
    document.addEventListener('visibilitychange', retryCloudIfNeeded);

    void loadCloudProfile().then((prof) => {
      if (!active) return;
      if (prof) {
        const { profile: normalized, migrated } = normalizeBrandProfile(prof);
        setProfile(normalized);
        if (migrated) {
          void saveProfileToCloud(normalized);
        }
      }
    });

    return () => {
      active = false;
      window.removeEventListener('online', retryCloudIfNeeded);
      document.removeEventListener('visibilitychange', retryCloudIfNeeded);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load leads & prospects ONLY when the broker opens the Painel (saves Firestore reads on public Vitrine/Catalogo visits)
  useEffect(() => {
    if (activeSection !== 'painel') return;
    let active = true;

    const unsubLeads = subscribeToCloudLeads((liveLeads) => {
      if (!active || !liveLeads || liveLeads.length === 0) return;
      setLeads((prev) => mergeLeadsPreservingLocal(liveLeads, prev, deletedLeadIdsRef.current));
    });

    void loadCloudProspects().then((cloudProspects) => {
      if (!active) return;
      if (cloudProspects && cloudProspects.length > 0) {
        setProspects(cloudProspects);
      }
    });

    return () => {
      active = false;
      unsubLeads();
    };
  }, [activeSection]);

  const handleEnsureVehiclePhotos = (vehicleId: string): Promise<Vehicle | null> => {
    const current = vehiclesRef.current.find((v) => v.id === vehicleId);
    if (!current) return Promise.resolve(null);
    if (current.cloudGalleryLoaded && (current.photos?.length ?? 0) > 1) {
      return Promise.resolve(current);
    }
    if ((current.photos?.length ?? 0) > 1) return Promise.resolve(current);

    const inFlight = loadingGalleriesRef.current.get(vehicleId);
    if (inFlight) return inFlight;

    const promise = (async (): Promise<Vehicle | null> => {
      try {
        const coverFallback: VehiclePhoto | undefined = current.imageUrl
          ? {
              slotId: current.coverSlotId || current.photos?.[0]?.slotId || 'capa-importada',
              label: current.coverLabel || current.photos?.[0]?.label || 'Foto Principal (Capa)',
              dataUrl: current.imageUrl,
            }
          : undefined;
        const cloudPhotos = await loadVehicleGalleryFromCloud(vehicleId, coverFallback);
        const latest = vehiclesRef.current.find((v) => v.id === vehicleId) ?? current;
        if (!cloudPhotos || cloudPhotos.length === 0) {
          // Do NOT poison cloudGalleryLoaded=true when cloud read failed or returned empty
          return latest;
        }
        // Never overwrite a richer local gallery with fewer cloud photos
        if ((latest.photos?.length ?? 0) > cloudPhotos.length) {
          return latest;
        }
        const hydratedVehicle: Vehicle = {
          ...latest,
          photos: cloudPhotos,
          imageUrl: cloudPhotos[0]?.dataUrl || latest.imageUrl || '',
          hasCloudGallery: cloudPhotos.length > 1 || Boolean(latest.hasCloudGallery),
          cloudGalleryLoaded: cloudPhotos.length > 1,
        };
        setVehicles((prev) =>
          prev.map((v) => (v.id === vehicleId ? hydratedVehicle : v))
        );
        return hydratedVehicle;
      } finally {
        loadingGalleriesRef.current.delete(vehicleId);
      }
    })();

    loadingGalleriesRef.current.set(vehicleId, promise);
    return promise;
  };

  // Auto-open a specific vehicle when someone visits a shared ?veiculo=<id> link (waits for IDB/Cloud load)
  useEffect(() => {
    if (openedSharedVehicleRef.current) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const sharedId = params.get('veiculo');
      if (!sharedId) {
        openedSharedVehicleRef.current = true;
        return;
      }
      const found = vehicles.find((v) => v.id === sharedId && v.status === 'published');
      if (found) {
        openedSharedVehicleRef.current = true;
        setSelectedVehicleId(found.id);
        void handleEnsureVehiclePhotos(found.id);
      }
    } catch {
      // Ignore URL parsing errors
    }
  }, [vehicles]);

  const handleNavigate = (section: AppSection) => {
    setActiveSection(section);
  };

  const handleSelectVehicle = (vehicle: Vehicle | null) => {
    setSelectedVehicleId(vehicle ? vehicle.id : null);
    if (vehicle) {
      void handleEnsureVehiclePhotos(vehicle.id);
    }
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

  const handleUpdateCatalogPhotos = (
    vehicleId: string,
    slotIds: string[],
    locked: boolean
  ) => {
    const cleanSlotIds = slotIds.slice(0, 3).map((s) => (typeof s === 'string' ? s.trim() : ''));
    if (cleanSlotIds.every((s) => !s)) return;
    hasMutatedVehiclesRef.current = true;
    setVehicles((prev) =>
      prev.map((v) =>
        v.id === vehicleId
          ? {
              ...v,
              catalogPhotoSlotIds: cleanSlotIds,
              catalogPhotosLocked: locked,
            }
          : v
      )
    );
    const existingForCatalog = vehiclesRef.current.find((v) => v.id === vehicleId);
    const updatedForCatalog = existingForCatalog
      ? {
          ...existingForCatalog,
          catalogPhotoSlotIds: cleanSlotIds,
          catalogPhotosLocked: locked,
        }
      : undefined;
    void updateVehicleMetadataInCloud(
      vehicleId,
      {
        catalogPhotoSlotIds: cleanSlotIds,
        catalogPhotosLocked: locked,
      },
      updatedForCatalog
    );
  };

  const autoCurateCatalogPhotosForVehicle = (vehicle: Vehicle) => {
    if (!vehicle || vehicle.catalogPhotosLocked) return;
    if ((vehicle.photos?.length ?? 0) < 2) return;
    void identifyCatalogPhotosVisually(vehicle).then((outcome) => {
      if (!outcome.slotIds) return;
      const resolved = outcome.slotIds.map((s) => s || '');
      if (resolved.every((s) => !s)) return;
      const latest = vehiclesRef.current.find((v) => v.id === vehicle.id);
      if (latest?.catalogPhotosLocked) return;
      handleUpdateCatalogPhotos(vehicle.id, resolved, false);
    });
  };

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
    void saveSingleVehicleToCloud(newVehicle).catch(() => {});
    autoCurateCatalogPhotosForVehicle(newVehicle);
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
    void saveSingleVehicleToCloud(newVehicle).catch(() => {});
    autoCurateCatalogPhotosForVehicle(newVehicle);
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
      const normalizedResult = result.map(normalizeVehicle);
      finalVehiclesToSave = normalizedResult;
      return normalizedResult;
    });

    const incomingIds = new Set(importedVehicles.map((v) => v.id));
    const changedVehicles = finalVehiclesToSave.filter((v) => incomingIds.has(v.id));
    const targets = changedVehicles.length > 0 ? changedVehicles : finalVehiclesToSave;

    if (targets.length > 0 && targets.length <= 5 && !isFirestoreQuotaBlocked()) {
      void saveVehiclesToCloudBatch(targets).then((res) => {
        if (res.quotaExceeded) {
          setPendingCloudSyncCount((prev) => prev + res.failedCount);
        }
      });
    } else if (targets.length > 0) {
      setPendingCloudSyncCount((prev) => prev + addedCount + updatedPhotosCount);
    }

    // Automatically curate catalog photos visually for newly imported vehicles (up to 6 immediately)
    targets.slice(0, 6).forEach((v) => {
      autoCurateCatalogPhotosForVehicle(v);
    });

    return { addedCount, updatedPhotosCount, skippedDuplicates };
  };

  const handleUpdateVehicleStatus = (id: string, status: VehicleStatus) => {
    hasMutatedVehiclesRef.current = true;
    const existing = vehiclesRef.current.find((v) => v.id === id);
    const updatedVehicle = existing ? { ...existing, status } : undefined;
    setVehicles((prev) => prev.map((v) => (v.id === id ? { ...v, status } : v)));
    void updateVehicleMetadataInCloud(id, { status }, updatedVehicle);
  };

  const handleDeleteVehicle = (id: string) => {
    hasMutatedVehiclesRef.current = true;
    setVehicles((prev) => prev.filter((v) => v.id !== id));
    setSelectedVehicleId((prev) => (prev === id ? null : prev));
    void deleteVehicleFromCloud(id);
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

    const existing = vehiclesRef.current.find((v) => v.id === id);
    const updatedVehicle = existing ? applyPatch(existing) : undefined;
    setVehicles((prev) => prev.map((v) => (v.id === id ? applyPatch(v) : v)));
    if (updatedVehicle) {
      const metadataPatch: Partial<Vehicle> = {
        brand: updatedVehicle.brand,
        model: updatedVehicle.model,
        version: updatedVehicle.version,
        year: updatedVehicle.year,
        highlights: updatedVehicle.highlights,
        commissionType: updatedVehicle.commissionType,
        commissionValue: updatedVehicle.commissionValue,
        fipePrice: updatedVehicle.fipePrice,
        listingPrice: updatedVehicle.listingPrice,
        licensePlate: updatedVehicle.licensePlate,
      };
      void updateVehicleMetadataInCloud(id, metadataPatch, updatedVehicle);
    }
  };

  const handleUpdateVehiclePhotos = (id: string, photos: VehiclePhoto[]) => {
    hasMutatedVehiclesRef.current = true;
    const firstValidPhoto = photos.find((p) => Boolean(p.dataUrl?.trim())) ?? photos[0];
    const nextImageUrl = firstValidPhoto ? firstValidPhoto.dataUrl : '';
    let updatedTarget: Vehicle | null = null;
    setVehicles((prev) => {
      const updated = prev.map((v) => {
        if (v.id !== id) return v;
        const nextVehicle: Vehicle = {
          ...v,
          photos,
          imageUrl: nextImageUrl,
          coverSlotId: firstValidPhoto?.slotId || v.coverSlotId,
          coverLabel: firstValidPhoto?.label || v.coverLabel,
          cloudGalleryLoaded: true,
        };
        updatedTarget = nextVehicle;
        return nextVehicle;
      });
      const target = updated.find((v) => v.id === id);
      if (target) void saveSingleVehicleToCloud(target).catch(() => {});
      return updated;
    });
    if (updatedTarget) {
      autoCurateCatalogPhotosForVehicle(updatedTarget);
    }
  };

  const handleCreateLead = (
    input: Omit<BuyerLead, 'id' | 'createdAt' | 'stage'>
  ) => {
    const nowIso = new Date().toISOString();
    const newLead: BuyerLead = {
      ...input,
      id: `lead-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      stage: 'novo',
      capturedAt: input.capturedAt || nowIso,
      createdAt: todayISO(),
    };
    setLeads((prev) => [newLead, ...prev]);
    void saveLeadToCloud(newLead);
  };

  const handleDeleteLead = (id: string) => {
    deletedLeadIdsRef.current.add(id);
    setLeads((prev) => prev.filter((lead) => lead.id !== id));
    void deleteLeadFromCloud(id);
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

  if (exclusiveCatalogMode) {
    return (
      <>
        <StandaloneCatalogView
          vehicles={vehicles}
          profile={profile}
          onSelectVehicle={handleSelectVehicle}
          onEnsureVehiclePhotos={handleEnsureVehiclePhotos}
          onCreateLead={handleCreateLead}
        />
        <VehicleDetailModal
          vehicle={selectedVehicle}
          profile={profile}
          onClose={() => handleSelectVehicle(null)}
          onCreateLead={handleCreateLead}
          onEnsureVehiclePhotos={handleEnsureVehiclePhotos}
        />
        <VipWelcomeModal
          profile={profile}
          enabled={!selectedVehicle}
          channel="lista_vip_catalogo"
          onCreateLead={handleCreateLead}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#09090B] text-zinc-100">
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
            onEnsureVehiclePhotos={handleEnsureVehiclePhotos}
            onCreateLead={handleCreateLead}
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
            onUpdateCatalogPhotos={handleUpdateCatalogPhotos}
            onDeleteVehicle={handleDeleteVehicle}
            onPreviewVehicle={(v) => handleSelectVehicle(v)}
            onEnsureVehiclePhotos={handleEnsureVehiclePhotos}
            pendingCloudSyncCount={pendingCloudSyncCount}
            onClearPendingCloudSync={() => setPendingCloudSyncCount(0)}
            onAddVehicleManually={handleBrokerAddVehicle}
            onImportVehicles={handleImportVehicles}
            onCreateLead={handleCreateLead}
            onDeleteLead={handleDeleteLead}
            onUpdateLeadStage={handleUpdateLeadStage}
            onUpdateLeadApproval={handleUpdateLeadApproval}
            onAddProspect={handleAddProspect}
            onUpdateProspectStatus={handleUpdateProspectStatus}
            onUpdateProfile={handleUpdateProfile}
            onResetDemoData={handleResetDemoData}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="bg-[#111114] border-t border-zinc-800 mt-auto pb-24 md:pb-0">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-5 text-xs text-zinc-400">
          <div>
            <p className="inline-flex items-center gap-1.5 font-display text-sm font-bold text-white">
              <span>{profile.brandName}</span>
              <VerifiedSeal className="w-4 h-4" />
            </p>
            <p className="mt-0.5 text-zinc-300">
              {profile.tagline}
            </p>
            <p className="mt-0.5 text-zinc-400">
              {profile.city} · WhatsApp {profile.whatsappNumber}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <button
              type="button"
              onClick={() => downloadBrokerVCard(profile)}
              className="font-semibold text-blue-400 hover:text-blue-300 transition-colors cursor-pointer"
            >
              Salvar nosso contato (.vcf)
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('vitrine')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Vitrine
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('vender')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Vender meu veículo
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('financiamento')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Financiamento
            </button>
            <button
              type="button"
              onClick={() => handleNavigate('painel')}
              className="hover:text-white transition-colors cursor-pointer"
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
        onEnsureVehiclePhotos={handleEnsureVehiclePhotos}
      />

      <VipWelcomeModal
        profile={profile}
        enabled={activeSection === 'vitrine' && !selectedVehicle}
        channel="lista_vip_vitrine"
        onCreateLead={handleCreateLead}
      />
    </div>
  );
}
