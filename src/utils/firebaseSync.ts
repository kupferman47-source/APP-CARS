import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  onSnapshot,
  orderBy,
  limit,
  query,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { BrokerProfile, BuyerLead, SellerProspect, Vehicle, VehiclePhoto } from '../types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export const FIRESTORE_UPGRADE_URL = `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${firebaseConfig.firestoreDatabaseId}/data?openUpgradeDialog=true`;
export const FIRESTORE_PRICING_URL = 'https://firebase.google.com/pricing#cloud-firestore';

const QUOTA_BLOCK_STORAGE_KEY = 'paraiso_firestore_quota_blocked_until_v1';
const QUOTA_PROBE_AT_STORAGE_KEY = 'paraiso_firestore_last_quota_hit_v1';
const MANUAL_PROBE_COOLDOWN_MS = 5 * 60 * 1000;

let db: ReturnType<typeof getFirestore> | null = null;
let auth: ReturnType<typeof getAuth> | null = null;
let memoryQuotaBlockedUntil = 0;
let memoryLastQuotaHitAt = 0;
const quotaListeners = new Set<(blocked: boolean) => void>();

function notifyQuotaListeners(blocked: boolean): void {
  quotaListeners.forEach((listener) => {
    try {
      listener(blocked);
    } catch {
      // Ignore subscriber error
    }
  });
}

export function subscribeQuotaBlocked(listener: (blocked: boolean) => void): () => void {
  quotaListeners.add(listener);
  return () => {
    quotaListeners.delete(listener);
  };
}

try {
  const apps = getApps();
  const app = apps.length === 0 ? initializeApp(firebaseConfig) : apps[0];
  db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  auth = getAuth(app);
} catch (e) {
  console.warn('Firebase init warning:', e);
}

export function isQuotaExhaustedError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'resource-exhausted') return true;
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /resource-exhausted|quota exceeded|free daily/i.test(msg);
}

function getNextPacificMidnightMs(): number {
  // Enterprise Firestore free-tier daily quota resets at midnight Pacific Time (~UTC-8).
  const now = new Date();
  const ptYear = now.getUTCFullYear();
  const ptMonth = now.getUTCMonth();
  const ptDay = now.getUTCDate();
  // Next 08:05 UTC (midnight PST) strictly in the future
  let candidate = Date.UTC(ptYear, ptMonth, ptDay, 8, 5, 0, 0);
  if (candidate <= now.getTime()) {
    candidate = Date.UTC(ptYear, ptMonth, ptDay + 1, 8, 5, 0, 0);
  }
  return candidate;
}

export function markFirestoreQuotaBlocked(): void {
  const until = getNextPacificMidnightMs();
  const now = Date.now();
  memoryQuotaBlockedUntil = until;
  memoryLastQuotaHitAt = now;
  try {
    localStorage.setItem(QUOTA_BLOCK_STORAGE_KEY, String(until));
    localStorage.setItem(QUOTA_PROBE_AT_STORAGE_KEY, String(now));
  } catch {
    // Ignore storage error
  }
  notifyQuotaListeners(true);
}

export function clearFirestoreQuotaBlock(): void {
  memoryQuotaBlockedUntil = 0;
  try {
    localStorage.removeItem(QUOTA_BLOCK_STORAGE_KEY);
  } catch {
    // Ignore storage error
  }
  notifyQuotaListeners(false);
}

function getLastQuotaHitAt(): number {
  let stored = 0;
  try {
    const raw = localStorage.getItem(QUOTA_PROBE_AT_STORAGE_KEY);
    stored = raw ? Number(raw) : 0;
  } catch {
    stored = 0;
  }
  return Math.max(memoryLastQuotaHitAt, Number.isFinite(stored) ? stored : 0);
}

export function isFirestoreQuotaBlocked(): boolean {
  const now = Date.now();
  if (memoryQuotaBlockedUntil > now) return true;
  try {
    const raw = localStorage.getItem(QUOTA_BLOCK_STORAGE_KEY);
    if (!raw) return false;
    const until = Number(raw);
    if (!Number.isFinite(until) || now >= until) {
      localStorage.removeItem(QUOTA_BLOCK_STORAGE_KEY);
      memoryQuotaBlockedUntil = 0;
      return false;
    }
    memoryQuotaBlockedUntil = until;
    return true;
  } catch {
    return memoryQuotaBlockedUntil > now;
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): void {
  if (isQuotaExhaustedError(error)) {
    markFirestoreQuotaBlocked();
    return;
  }
  const errMessage = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  if (/Missing or insufficient permissions/i.test(errMessage)) {
    throw new Error(JSON.stringify(errInfo));
  }
}

export async function testConnection(): Promise<void> {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

function cleanFirestoreData<T>(data: T): T {
  return JSON.parse(JSON.stringify(data));
}

// Split storage strategy (v2 - Crisp WebP HD, zero cover duplication, quota-safe):
// - Browser IndexedDB keeps full 1440px photos untouched on the broker's device.
// - Firestore stores the cover ONCE in /vehicles/{id}.imageUrl (760px WebP, <= 32k chars / ~24 KiB binary ≈ 40 KiB JPEG)
//   and up to 3 additional prioritized gallery photos in /vehicles/{id}/photos/p_01..p_03
//   (960px WebP, <= 44k chars / ~33 KiB binary ≈ 55 KiB JPEG each).
// - Total per 4-photo vehicle: ~175-190 KiB (~19k write units for 103 cars = <50% of 40k daily free cap),
//   while cutting read units per visitor by ~50% and keeping photos sharp on phones and PDF catalogs.
export const CLOUD_PHOTO_QUALITY_VERSION = 2;

const MAX_INLINE_VEHICLE_CHARS = 38_000;
const MAX_COVER_THUMB_CHARS = 32_000;
const MAX_SINGLE_PHOTO_DOC_CHARS = 44_000;
const MAX_CLOUD_PHOTOS_PER_VEHICLE = 4;

let cachedWebpSupport: boolean | null = null;

function supportsWebpEncoding(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  if (typeof document === 'undefined') {
    cachedWebpSupport = false;
    return false;
  }
  try {
    const testCanvas = document.createElement('canvas');
    testCanvas.width = 2;
    testCanvas.height = 2;
    cachedWebpSupport = testCanvas.toDataURL('image/webp', 0.8).startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

async function encodePhotoForFirestore(
  dataUrl: string,
  maxChars: number,
  variant: 'cover' | 'gallery'
): Promise<string> {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return typeof dataUrl === 'string' ? dataUrl : '';
  }
  if (typeof document === 'undefined') return dataUrl;

  const useWebp = supportsWebpEncoding();
  const mimeType = useWebp ? 'image/webp' : 'image/jpeg';

  // If already encoded in the preferred modern format and within size budget, keep as-is
  if (dataUrl.startsWith(`data:${mimeType};`) && dataUrl.length <= maxChars) {
    return dataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const natW = img.naturalWidth || img.width || 960;
      const natH = img.naturalHeight || img.height || 720;

      // Balanced WebP ladder: preserves crisp bodywork, dashboards, and plate stamps without blowing quota
      const attempts =
        variant === 'cover'
          ? [
              { dim: 760, q: useWebp ? 0.78 : 0.74 },
              { dim: 720, q: useWebp ? 0.72 : 0.68 },
              { dim: 660, q: useWebp ? 0.68 : 0.64 },
              { dim: 600, q: useWebp ? 0.64 : 0.60 },
              { dim: 540, q: useWebp ? 0.60 : 0.56 },
            ]
          : [
              { dim: 960, q: useWebp ? 0.80 : 0.76 },
              { dim: 880, q: useWebp ? 0.74 : 0.70 },
              { dim: 800, q: useWebp ? 0.70 : 0.66 },
              { dim: 720, q: useWebp ? 0.66 : 0.62 },
              { dim: 640, q: useWebp ? 0.62 : 0.58 },
            ];

      let best = dataUrl;
      for (const { dim, q } of attempts) {
        const scale = Math.min(1, dim / Math.max(natW, natH));
        const w = Math.max(1, Math.round(natW * scale));
        const h = Math.max(1, Math.round(natH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        const out = canvas.toDataURL(mimeType, q);
        best = out;
        if (out.length <= maxChars) {
          resolve(out);
          return;
        }
      }
      resolve(best);
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function stripOriginalPhotoBlobs(photos: VehiclePhoto[]): VehiclePhoto[] {
  return photos
    .filter((p) => p && typeof p.dataUrl === 'string' && p.dataUrl.length > 0)
    .map((p) => ({
      slotId: p.slotId,
      label: p.label,
      dataUrl: p.dataUrl,
    }));
}

export function hasUpgradableLocalPhotos(v: Vehicle): boolean {
  const coverLen = typeof v.imageUrl === 'string' ? v.imageUrl.length : 0;
  if (typeof v.imageUrl === 'string' && v.imageUrl && !v.imageUrl.startsWith('data:image/')) {
    return true;
  }
  if (coverLen > 14_000) return true;
  if (Array.isArray(v.photos)) {
    return v.photos.some(
      (p) => typeof p?.dataUrl === 'string' && p.dataUrl.length > 18_000
    );
  }
  return false;
}

async function prepareVehicleAndGalleryDocs(vehicle: Vehicle): Promise<{
  summaryDoc: Record<string, unknown>;
  photoDocs: Array<{ id: string; data: { slotId: string; label: string; dataUrl: string; order: number } }>;
}> {
  const cleaned = cleanFirestoreData(vehicle);
  const { cloudGalleryLoaded: _ignoredLoaded, ...baseVehicle } = cleaned;

  const rawPhotos = Array.isArray(baseVehicle.photos)
    ? stripOriginalPhotoBlobs(baseVehicle.photos)
    : [];
  const rawCover =
    (typeof baseVehicle.imageUrl === 'string' && baseVehicle.imageUrl) ||
    (typeof rawPhotos[0]?.dataUrl === 'string' ? rawPhotos[0].dataUrl : '');

  const firstSlotId = rawPhotos[0]?.slotId || baseVehicle.coverSlotId || 'capa-importada';
  const firstLabel = rawPhotos[0]?.label || baseVehicle.coverLabel || 'Foto Principal (Capa)';

  // Fast path for non-data-URL (hosted asset) single/few-photo vehicles that are already tiny
  const hasOnlyExternalUrls =
    rawCover &&
    !rawCover.startsWith('data:image/') &&
    rawPhotos.every((p) => !p.dataUrl.startsWith('data:image/'));

  if (hasOnlyExternalUrls && JSON.stringify({ ...baseVehicle, photos: rawPhotos, imageUrl: rawCover }).length <= MAX_INLINE_VEHICLE_CHARS) {
    return {
      summaryDoc: {
        ...baseVehicle,
        imageUrl: rawCover,
        coverSlotId: firstSlotId,
        coverLabel: firstLabel,
        photos: rawPhotos,
        hasCloudGallery: false,
        cloudPhotoQuality: CLOUD_PHOTO_QUALITY_VERSION,
      },
      photoDocs: [],
    };
  }

  // Encode cover ONCE in crisp 960px WebP (stored in summaryDoc.imageUrl, never duplicated)
  const crispCover = await encodePhotoForFirestore(rawCover, MAX_COVER_THUMB_CHARS, 'cover');

  // Build prioritized photo list (up to 4 total: index 0 = cover, indices 1..3 = gallery subcollection)
  const prioritizedPhotos: VehiclePhoto[] = [];
  const addedUrls = new Set<string>();
  const addedSlots = new Set<string>();

  const addIfNew = (photo: VehiclePhoto | undefined) => {
    if (!photo || !photo.dataUrl) return;
    if (addedUrls.has(photo.dataUrl)) return;
    const slotKey = (photo.slotId || '').trim().toLowerCase();
    if (slotKey && addedSlots.has(slotKey)) return;
    addedUrls.add(photo.dataUrl);
    if (slotKey) addedSlots.add(slotKey);
    prioritizedPhotos.push(photo);
  };

  // Always reserve index 0 for the cover photo
  if (rawPhotos[0]) {
    addIfNew(rawPhotos[0]);
  } else if (rawCover) {
    addIfNew({ slotId: firstSlotId, label: firstLabel, dataUrl: rawCover });
  }

  // Next prioritize the 3 PDF catalog angles (Externa 1, Externa 2, Painel inteiro)
  if (Array.isArray(baseVehicle.catalogPhotoSlotIds) && baseVehicle.catalogPhotoSlotIds.length > 0) {
    for (const sid of baseVehicle.catalogPhotoSlotIds) {
      const target = rawPhotos.find(
        (p) => (p.slotId || '').toLowerCase() === String(sid || '').toLowerCase()
      );
      addIfNew(target);
    }
  } else if (rawPhotos.length > MAX_CLOUD_PHOTOS_PER_VEHICLE) {
    const rearOrOtherExt = rawPhotos.find((p, idx) => {
      if (idx === 0) return false;
      const meta = `${p.slotId || ''} ${p.label || ''}`.toLowerCase();
      return /traseir|lateral|dianteira-direita|3\/4/i.test(meta);
    });
    const fullDash = rawPhotos.find((p) => {
      const meta = `${p.slotId || ''} ${p.label || ''}`.toLowerCase();
      return (
        /painel|volante|multim[ií]dia|cockpit|console/i.test(meta) &&
        !/hod[oô]metro|od[oô]metro|veloc[ií]metro|quilometragem|instrumentos|\bkm\b/i.test(meta)
      );
    });
    addIfNew(rearOrOtherExt);
    addIfNew(fullDash);
  }

  for (const p of rawPhotos) {
    if (prioritizedPhotos.length >= MAX_CLOUD_PHOTOS_PER_VEHICLE) break;
    addIfNew(p);
  }

  // Only store the additional gallery photos (indices 1..3) in /vehicles/{id}/photos
  // because index 0 (the cover) is already stored in crisp 960px WebP in summaryDoc.imageUrl
  const additionalPhotos = prioritizedPhotos.slice(1, MAX_CLOUD_PHOTOS_PER_VEHICLE);
  const photoDocs: Array<{
    id: string;
    data: { slotId: string; label: string; dataUrl: string; order: number };
  }> = [];

  for (let i = 0; i < additionalPhotos.length; i++) {
    const p = additionalPhotos[i];
    const url = typeof p?.dataUrl === 'string' ? p.dataUrl : '';
    if (!url) continue;
    const fitUrl = await encodePhotoForFirestore(url, MAX_SINGLE_PHOTO_DOC_CHARS, 'gallery');
    if (fitUrl.length > 180_000) continue; // strict Firestore 1 MiB & quota guard
    const orderIdx = i + 1;
    photoDocs.push({
      id: `p_${String(orderIdx).padStart(2, '0')}`,
      data: {
        slotId: p.slotId || `foto-${String(orderIdx + 1).padStart(2, '0')}`,
        label: p.label || `Foto ${orderIdx + 1}`,
        dataUrl: fitUrl,
        order: orderIdx,
      },
    });
  }

  const summaryDoc: Record<string, unknown> = {
    ...baseVehicle,
    imageUrl: crispCover,
    coverSlotId: firstSlotId,
    coverLabel: firstLabel,
    // Keep summaryDoc.photos empty in Firestore so the cover is NEVER stored twice;
    // normalizeVehicle() reconstructs photos = [cover] automatically on load.
    photos: [],
    hasCloudGallery: photoDocs.length > 0,
    cloudPhotoQuality: CLOUD_PHOTO_QUALITY_VERSION,
  };

  return { summaryDoc, photoDocs };
}

function isVehicleSummaryAlreadySynced(localV: Vehicle, cloudV: Vehicle | undefined): boolean {
  if (!cloudV) return false;
  const localPhotoCount = Math.min(
    MAX_CLOUD_PHOTOS_PER_VEHICLE,
    Array.isArray(localV.photos) ? localV.photos.length : 0
  );
  const expectsCloudGallery = localPhotoCount > 1;
  if (expectsCloudGallery && !cloudV.hasCloudGallery && (cloudV.photos?.length ?? 0) <= 1) {
    return false;
  }
  // Automatically upgrade legacy low-res v1 cloud photos when this device has sharp originals
  if ((cloudV.cloudPhotoQuality ?? 1) < CLOUD_PHOTO_QUALITY_VERSION && hasUpgradableLocalPhotos(localV)) {
    return false;
  }
  if (
    cloudV.status !== localV.status ||
    cloudV.listingPrice !== localV.listingPrice ||
    cloudV.fipePrice !== localV.fipePrice ||
    cloudV.brand !== localV.brand ||
    cloudV.model !== localV.model ||
    cloudV.year !== localV.year ||
    Boolean(cloudV.catalogPhotosLocked) !== Boolean(localV.catalogPhotosLocked) ||
    JSON.stringify(cloudV.catalogPhotoSlotIds || []) !== JSON.stringify(localV.catalogPhotoSlotIds || [])
  ) {
    return false;
  }
  return true;
}

// --------------------------------------------------------------------------
// VEHICLES (Summary in /vehicles/{id}, galleries in /vehicles/{id}/photos/{p})
// --------------------------------------------------------------------------

export async function loadCloudVehicles(): Promise<Vehicle[] | null> {
  if (!db) return null;
  try {
    const q = query(collection(db, 'vehicles'), limit(250));
    const snapshot = await getDocs(q);
    if (snapshot.empty) return null;
    const list: Vehicle[] = [];
    snapshot.forEach((docSnap) => {
      list.push(docSnap.data() as Vehicle);
    });
    return list;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'vehicles');
    return null;
  }
}

export async function loadVehicleGalleryFromCloud(
  vehicleId: string,
  coverFallback?: VehiclePhoto
): Promise<VehiclePhoto[] | null> {
  if (!db || !vehicleId) return null;
  try {
    const photosRef = collection(db, 'vehicles', vehicleId, 'photos');
    const q = query(photosRef, orderBy('order', 'asc'), limit(15));
    const snap = await getDocs(q);
    if (snap.empty) return coverFallback?.dataUrl ? [coverFallback] : null;

    const rawEntries: Array<VehiclePhoto & { order: number }> = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as {
        slotId?: string;
        label?: string;
        dataUrl?: string;
        order?: number;
      };
      if (typeof data.dataUrl === 'string' && data.dataUrl) {
        rawEntries.push({
          slotId: data.slotId || docSnap.id,
          label: data.label || 'Foto do veículo',
          dataUrl: data.dataUrl,
          order: typeof data.order === 'number' ? data.order : 99,
        });
      }
    });

    if (rawEntries.length === 0) {
      return coverFallback?.dataUrl ? [coverFallback] : null;
    }

    const photos: VehiclePhoto[] = [];
    const firstEntry = rawEntries[0];
    const hasLegacyCoverDoc = firstEntry.order === 0;

    if (coverFallback?.dataUrl) {
      if (hasLegacyCoverDoc) {
        // Legacy v1 doc has p_00 — keep whichever copy (summary vs p_00) is sharper, without duplicating
        const useSummaryCover = coverFallback.dataUrl.length >= firstEntry.dataUrl.length;
        photos.push({
          slotId: useSummaryCover ? coverFallback.slotId : firstEntry.slotId,
          label: useSummaryCover ? coverFallback.label : firstEntry.label,
          dataUrl: useSummaryCover ? coverFallback.dataUrl : firstEntry.dataUrl,
        });
        for (let i = 1; i < rawEntries.length; i++) {
          photos.push({
            slotId: rawEntries[i].slotId,
            label: rawEntries[i].label,
            dataUrl: rawEntries[i].dataUrl,
          });
        }
      } else {
        // New v2 doc stores crisp 960px cover in summaryDoc.imageUrl and p_01..p_03 in subcollection
        photos.push(coverFallback);
        const coverSlotLower = (coverFallback.slotId || '').toLowerCase();
        for (const entry of rawEntries) {
          if (entry.dataUrl === coverFallback.dataUrl) continue;
          if (coverSlotLower && entry.slotId.toLowerCase() === coverSlotLower) continue;
          photos.push({
            slotId: entry.slotId,
            label: entry.label,
            dataUrl: entry.dataUrl,
          });
        }
      }
    } else {
      for (const entry of rawEntries) {
        photos.push({
          slotId: entry.slotId,
          label: entry.label,
          dataUrl: entry.dataUrl,
        });
      }
    }

    return photos.length > 0 ? photos : null;
  } catch (err) {
    console.warn(`Failed to load gallery for ${vehicleId}:`, err);
    return null;
  }
}

function isDocumentNotFoundError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'not-found') return true;
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /no document to update|not-found/i.test(msg);
}

export async function updateVehicleMetadataInCloud(
  vehicleId: string,
  patch: Partial<Vehicle>,
  fallbackVehicle?: Vehicle
): Promise<void> {
  if (!db || !vehicleId || isFirestoreQuotaBlocked()) return;
  try {
    const vRef = doc(db, 'vehicles', vehicleId);
    const cleanedPatch = cleanFirestoreData(patch);
    await updateDoc(vRef, cleanedPatch);
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaBlocked();
      return;
    }
    if (isDocumentNotFoundError(err)) {
      if (fallbackVehicle) {
        await saveSingleVehicleToCloud({ ...fallbackVehicle, ...patch }).catch(() => {});
      }
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, `vehicles/${vehicleId}`);
  }
}

export async function saveSingleVehicleToCloud(
  vehicle: Vehicle,
  options?: { ignoreQuotaBlock?: boolean }
): Promise<{ quotaExceeded?: boolean }> {
  if (!db || !vehicle.id) return {};
  if (!options?.ignoreQuotaBlock && isFirestoreQuotaBlocked()) {
    return { quotaExceeded: true };
  }
  try {
    const { summaryDoc, photoDocs } = await prepareVehicleAndGalleryDocs(vehicle);
    const vRef = doc(db, 'vehicles', vehicle.id);
    await setDoc(vRef, summaryDoc, { merge: true });

    if (photoDocs.length > 0) {
      const batch = writeBatch(db);
      // Clean up any legacy low-res p_00 cover duplicate from v1 syncs
      batch.delete(doc(db, 'vehicles', vehicle.id, 'photos', 'p_00'));
      for (const pDoc of photoDocs) {
        const pRef = doc(db, 'vehicles', vehicle.id, 'photos', pDoc.id);
        batch.set(pRef, pDoc.data);
      }
      await batch.commit();
    }
    return {};
  } catch (err) {
    if (isQuotaExhaustedError(err)) {
      markFirestoreQuotaBlocked();
      return { quotaExceeded: true };
    }
    handleFirestoreError(err, OperationType.WRITE, `vehicles/${vehicle.id}`);
    throw err;
  }
}

export async function saveVehiclesToCloudBatch(
  vehicles: Vehicle[],
  onProgress?: (done: number, total: number) => void,
  options?: { forceFullSync?: boolean; manualTrigger?: boolean }
): Promise<{
  savedCount: number;
  skippedCount: number;
  failedCount: number;
  quotaExceeded: boolean;
  lastError?: string;
}> {
  if (!db || vehicles.length === 0) {
    return { savedCount: 0, skippedCount: 0, failedCount: 0, quotaExceeded: false };
  }

  // Guard against quota-exhaustion storms: if blocked less than 5 minutes ago, skip hitting Firestore
  if (isFirestoreQuotaBlocked()) {
    const msSinceHit = Date.now() - getLastQuotaHitAt();
    if (!options?.manualTrigger || msSinceHit < MANUAL_PROBE_COOLDOWN_MS) {
      return {
        savedCount: 0,
        skippedCount: 0,
        failedCount: vehicles.length,
        quotaExceeded: true,
        lastError: 'Cota diária gratuita de gravações do Firebase atingida.',
      };
    }
    clearFirestoreQuotaBlock();
  }

  let cloudMap = new Map<string, Vehicle>();
  if (!options?.forceFullSync) {
    try {
      const existingCloud = await loadCloudVehicles();
      if (existingCloud) {
        cloudMap = new Map(existingCloud.map((v) => [v.id, v]));
      }
    } catch {
      // Proceed without skip map if read failed
    }
  }

  const targets = options?.forceFullSync
    ? vehicles
    : vehicles.filter((v) => v?.id && !isVehicleSummaryAlreadySynced(v, cloudMap.get(v.id)));
  const skippedCount = vehicles.length - targets.length;

  if (targets.length === 0) {
    onProgress?.(vehicles.length, vehicles.length);
    return { savedCount: 0, skippedCount, failedCount: 0, quotaExceeded: false };
  }

  let savedCount = 0;
  let failedCount = 0;
  let quotaExceeded = false;
  let lastError: string | undefined;
  const total = targets.length;

  onProgress?.(0, total);

  for (let i = 0; i < total; i++) {
    const v = targets[i];
    if (!v?.id) {
      onProgress?.(i + 1, total);
      continue;
    }
    if (i > 0 && isFirestoreQuotaBlocked()) {
      quotaExceeded = true;
      failedCount = total - savedCount;
      lastError = 'Cota diária gratuita de gravações do Firebase atingida.';
      break;
    }
    try {
      const res = await saveSingleVehicleToCloud(v, {
        ignoreQuotaBlock: options?.manualTrigger && i === 0,
      });
      if (res.quotaExceeded) {
        quotaExceeded = true;
        failedCount = total - savedCount;
        lastError = 'Cota diária gratuita de gravações do Firebase atingida.';
        break;
      }
      savedCount += 1;
    } catch (err) {
      if (isQuotaExhaustedError(err)) {
        markFirestoreQuotaBlocked();
        quotaExceeded = true;
        failedCount = total - savedCount;
        lastError = 'Cota diária gratuita de gravações do Firebase atingida.';
        break;
      }
      failedCount += 1;
      lastError = err instanceof Error ? err.message : String(err);
      console.warn(`Failed syncing vehicle ${v.id}:`, lastError);
    }
    onProgress?.(i + 1, total);
  }

  return { savedCount, skippedCount, failedCount, quotaExceeded, lastError };
}

export async function deleteVehicleFromCloud(vehicleId: string): Promise<void> {
  if (!db || !vehicleId || isFirestoreQuotaBlocked()) return;
  try {
    const vRef = doc(db, 'vehicles', vehicleId);
    await deleteDoc(vRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `vehicles/${vehicleId}`);
  }
}

export function subscribeToCloudVehicles(onUpdate: (vehicles: Vehicle[]) => void): () => void {
  if (!db) return () => {};
  try {
    const q = query(collection(db, 'vehicles'), limit(250));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        if (snapshot.empty) return;
        const list: Vehicle[] = [];
        snapshot.forEach((docSnap) => {
          list.push(docSnap.data() as Vehicle);
        });
        onUpdate(list);
      },
      (err) => {
        if (isQuotaExhaustedError(err)) {
          markFirestoreQuotaBlocked();
        }
        console.warn('Vehicles subscription error:', err);
      }
    );
    return unsubscribe;
  } catch {
    return () => {};
  }
}

// --------------------------------------------------------------------------
// LEADS (Stored in /leads collection)
// --------------------------------------------------------------------------

export async function loadCloudLeads(): Promise<BuyerLead[] | null> {
  if (!db) return null;
  try {
    const q = query(collection(db, 'leads'), limit(100));
    const snapshot = await getDocs(q);
    if (snapshot.empty) return null;
    const list: BuyerLead[] = [];
    snapshot.forEach((docSnap) => {
      list.push(docSnap.data() as BuyerLead);
    });
    return list;
  } catch {
    return null;
  }
}

export async function saveLeadToCloud(lead: BuyerLead): Promise<void> {
  if (!db || !lead.id || isFirestoreQuotaBlocked()) return;
  try {
    await setDoc(doc(db, 'leads', lead.id), cleanFirestoreData(lead), { merge: true });
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaBlocked();
    console.warn('Failed to save lead to Firestore:', err);
  }
}

export async function deleteLeadFromCloud(leadId: string): Promise<void> {
  if (!db || !leadId || isFirestoreQuotaBlocked()) return;
  try {
    await deleteDoc(doc(db, 'leads', leadId));
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaBlocked();
    console.warn('Failed to delete lead from Firestore:', err);
  }
}

export async function batchSaveLeadsToCloud(leads: BuyerLead[]): Promise<void> {
  if (!db || leads.length === 0 || isFirestoreQuotaBlocked()) return;
  try {
    const batch = writeBatch(db);
    for (const l of leads.slice(0, 50)) {
      if (l.id) batch.set(doc(db, 'leads', l.id), cleanFirestoreData(l), { merge: true });
    }
    await batch.commit();
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaBlocked();
    console.warn('Failed to batch save leads to Firestore:', err);
  }
}

export function subscribeToCloudLeads(onUpdate: (leads: BuyerLead[]) => void): () => void {
  if (!db) return () => {};
  try {
    const q = query(collection(db, 'leads'), limit(150));
    return onSnapshot(
      q,
      (snapshot) => {
        if (snapshot.empty) return;
        const list: BuyerLead[] = [];
        snapshot.forEach((docSnap) => list.push(docSnap.data() as BuyerLead));
        onUpdate(list);
      },
      (err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaBlocked();
      }
    );
  } catch {
    return () => {};
  }
}

// --------------------------------------------------------------------------
// PROSPECTS (Stored in /prospects collection)
// --------------------------------------------------------------------------

export async function loadCloudProspects(): Promise<SellerProspect[] | null> {
  if (!db) return null;
  try {
    const q = query(collection(db, 'prospects'), limit(100));
    const snapshot = await getDocs(q);
    if (snapshot.empty) return null;
    const list: SellerProspect[] = [];
    snapshot.forEach((docSnap) => {
      list.push(docSnap.data() as SellerProspect);
    });
    return list;
  } catch {
    return null;
  }
}

export async function saveProspectToCloud(prospect: SellerProspect): Promise<void> {
  if (!db || !prospect.id || isFirestoreQuotaBlocked()) return;
  try {
    await setDoc(doc(db, 'prospects', prospect.id), cleanFirestoreData(prospect), { merge: true });
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaBlocked();
    console.warn('Failed to save prospect to Firestore:', err);
  }
}

export async function batchSaveProspectsToCloud(prospects: SellerProspect[]): Promise<void> {
  if (!db || prospects.length === 0 || isFirestoreQuotaBlocked()) return;
  try {
    const batch = writeBatch(db);
    for (const p of prospects.slice(0, 50)) {
      if (p.id) batch.set(doc(db, 'prospects', p.id), cleanFirestoreData(p), { merge: true });
    }
    await batch.commit();
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaBlocked();
    console.warn('Failed to batch save prospects to Firestore:', err);
  }
}

export function subscribeToCloudProspects(onUpdate: (prospects: SellerProspect[]) => void): () => void {
  if (!db) return () => {};
  try {
    const q = query(collection(db, 'prospects'), limit(100));
    return onSnapshot(
      q,
      (snapshot) => {
        if (snapshot.empty) return;
        const list: SellerProspect[] = [];
        snapshot.forEach((docSnap) => list.push(docSnap.data() as SellerProspect));
        onUpdate(list);
      },
      (err) => {
        if (isQuotaExhaustedError(err)) markFirestoreQuotaBlocked();
      }
    );
  } catch {
    return () => {};
  }
}

// --------------------------------------------------------------------------
// BROKER PROFILE (Stored in /profile/main)
// --------------------------------------------------------------------------

export async function loadCloudProfile(): Promise<BrokerProfile | null> {
  if (!db) return null;
  try {
    const snap = await getDoc(doc(db, 'profile', 'main'));
    if (snap.exists()) return snap.data() as BrokerProfile;
    return null;
  } catch {
    return null;
  }
}

export async function saveProfileToCloud(profile: BrokerProfile): Promise<void> {
  if (!db || isFirestoreQuotaBlocked()) return;
  try {
    await setDoc(doc(db, 'profile', 'main'), cleanFirestoreData(profile), { merge: true });
  } catch (err) {
    if (isQuotaExhaustedError(err)) markFirestoreQuotaBlocked();
    console.warn('Failed to save profile to Firestore:', err);
  }
}
