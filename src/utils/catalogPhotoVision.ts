import type { Vehicle } from '../types';

export type VisualPhotoTriple = [string | undefined, string | undefined, string | undefined];
export type VisualSlotIdTriple = [string | undefined, string | undefined, string | undefined];

interface CachedVisualSelectionEntry {
  signature: string;
  urls: VisualPhotoTriple;
  slotIds?: VisualSlotIdTriple;
  manual?: boolean;
  updatedAt: number;
}

interface RawGalleryItem {
  slotId: string;
  url: string;
  label: string;
}

const VISION_CACHE_KEY = 'rotaprime_catalog_photo_vision_v1';
const MAX_CACHE_ENTRIES = 350;

let memoryCache: Record<string, CachedVisualSelectionEntry> | null = null;
const inFlightRequests = new Map<
  string,
  Promise<{ urls: VisualPhotoTriple; slotIds: VisualSlotIdTriple } | null>
>();
let rateLimitBlockedUntil = 0;

function getVehicleGalleryWithSlots(vehicle: Vehicle): RawGalleryItem[] {
  const seen = new Set<string>();
  const items: RawGalleryItem[] = [];

  if (Array.isArray(vehicle.photos) && vehicle.photos.length > 0) {
    for (let i = 0; i < vehicle.photos.length; i++) {
      const photo = vehicle.photos[i];
      if (photo.dataUrl && !seen.has(photo.dataUrl)) {
        seen.add(photo.dataUrl);
        items.push({
          slotId: photo.slotId || `foto-${String(i + 1).padStart(2, '0')}`,
          url: photo.dataUrl,
          label: photo.label || 'Foto do veículo',
        });
      }
    }
  }

  if (items.length === 0 && typeof vehicle.imageUrl === 'string' && vehicle.imageUrl) {
    items.push({
      slotId: 'capa',
      url: vehicle.imageUrl,
      label: 'Foto principal',
    });
  }

  return items;
}

function loadCache(): Record<string, CachedVisualSelectionEntry> {
  if (memoryCache) return memoryCache;
  try {
    const raw = localStorage.getItem(VISION_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, CachedVisualSelectionEntry>;
      if (parsed && typeof parsed === 'object') {
        memoryCache = parsed;
        return memoryCache;
      }
    }
  } catch {
    // Ignore storage read errors
  }
  memoryCache = {};
  return memoryCache;
}

function saveCache(cache: Record<string, CachedVisualSelectionEntry>): void {
  const keys = Object.keys(cache);
  if (keys.length > MAX_CACHE_ENTRIES) {
    keys
      .sort((a, b) => (cache[a]?.updatedAt ?? 0) - (cache[b]?.updatedAt ?? 0))
      .slice(0, keys.length - MAX_CACHE_ENTRIES)
      .forEach((k) => {
        delete cache[k];
      });
  }
  try {
    localStorage.setItem(VISION_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
}

function shortHash(input: string): string {
  let h = 2166136261;
  const step = Math.max(1, Math.floor(input.length / 64));
  for (let i = 0; i < input.length; i += step) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${input.length}:${(h >>> 0).toString(36)}`;
}

export function buildVehiclePhotosSignature(vehicle: Vehicle): string {
  const photos = getVehicleGalleryWithSlots(vehicle);
  return photos.map((p) => shortHash(p.url)).join('|');
}

export function getCachedVisualCatalogSelection(vehicle: Vehicle): VisualPhotoTriple | null {
  const cache = loadCache();
  const entry = cache[vehicle.id];
  if (!entry) return null;

  const gallery = getVehicleGalleryWithSlots(vehicle);
  const byUrl = new Set(gallery.map((p) => p.url));
  const bySlot = new Map(gallery.map((p) => [p.slotId, p.url]));

  // First try resolving via slotIds (survives cloud JPEG re-compression!), then exact URL
  const resolveAt = (idx: 0 | 1 | 2): string | undefined => {
    const sid = entry.slotIds?.[idx];
    if (sid && bySlot.has(sid)) return bySlot.get(sid);
    const u = entry.urls?.[idx];
    if (u && byUrl.has(u)) return u;
    return undefined;
  };

  if (entry.signature !== buildVehiclePhotosSignature(vehicle) && !entry.manual) {
    return null;
  }

  const resolved: VisualPhotoTriple = [resolveAt(0), resolveAt(1), resolveAt(2)];
  if (!resolved[0] && !resolved[1] && !resolved[2]) return null;
  return resolved;
}

export function isCachedVisualSelectionManual(vehicle: Vehicle): boolean {
  if (vehicle.catalogPhotosLocked) return true;
  const cache = loadCache();
  return Boolean(cache[vehicle.id]?.manual);
}

export function saveVisualCatalogSelection(
  vehicle: Vehicle,
  urls: VisualPhotoTriple,
  options?: { manual?: boolean }
): VisualSlotIdTriple {
  const gallery = getVehicleGalleryWithSlots(vehicle);
  const urlToSlot = new Map(gallery.map((p) => [p.url, p.slotId]));
  const slotIds: VisualSlotIdTriple = [
    urls[0] ? urlToSlot.get(urls[0]) : undefined,
    urls[1] ? urlToSlot.get(urls[1]) : undefined,
    urls[2] ? urlToSlot.get(urls[2]) : undefined,
  ];

  const cache = loadCache();
  cache[vehicle.id] = {
    signature: buildVehiclePhotosSignature(vehicle),
    urls,
    slotIds,
    manual: Boolean(options?.manual),
    updatedAt: Date.now(),
  };
  saveCache(cache);
  return slotIds;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar imagem para análise visual'));
    img.src = src;
  });
}

async function renderVisionThumbnailBase64(
  src: string,
  maxDim = 256
): Promise<{ base64: string; mimeType: string } | null> {
  try {
    const img = await loadImageElement(src);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;

    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.68);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    return {
      base64: dataUrl.slice(commaIdx + 1),
      mimeType: 'image/jpeg',
    };
  } catch {
    return null;
  }
}

/**
 * Visually inspects the vehicle's actual photos via /api/catalog/select-photos
 * to pick 2 exterior photos from different angles + 1 full dashboard photo (painel inteiro),
 * ignoring potentially mislabeled photo names. Results are cached in localStorage per vehicle photo set.
 */
export async function identifyCatalogPhotosVisually(
  vehicle: Vehicle,
  options?: { force?: boolean }
): Promise<{
  urls: VisualPhotoTriple | null;
  slotIds: VisualSlotIdTriple | null;
  fromCache: boolean;
  rateLimited?: boolean;
  error?: string;
}> {
  const photos = getVehicleGalleryWithSlots(vehicle);
  if (photos.length <= 1) {
    return { urls: null, slotIds: null, fromCache: true };
  }

  if (!options?.force) {
    const cached = getCachedVisualCatalogSelection(vehicle);
    if (cached) {
      const urlToSlot = new Map(photos.map((p) => [p.url, p.slotId]));
      const slotIds: VisualSlotIdTriple = [
        cached[0] ? urlToSlot.get(cached[0]) : undefined,
        cached[1] ? urlToSlot.get(cached[1]) : undefined,
        cached[2] ? urlToSlot.get(cached[2]) : undefined,
      ];
      return { urls: cached, slotIds, fromCache: true };
    }
  }

  if (Date.now() < rateLimitBlockedUntil) {
    return {
      urls: null,
      slotIds: null,
      fromCache: false,
      rateLimited: true,
      error: 'Aguarde alguns segundos antes de analisar mais veículos.',
    };
  }

  const key = `${vehicle.id}:${buildVehiclePhotosSignature(vehicle)}`;
  const existingPromise = inFlightRequests.get(key);
  if (existingPromise) {
    const res = await existingPromise;
    return {
      urls: res?.urls ?? null,
      slotIds: res?.slotIds ?? null,
      fromCache: false,
    };
  }

  let rateLimited = false;
  let errorMsg: string | undefined;

  const promise = (async (): Promise<{
    urls: VisualPhotoTriple;
    slotIds: VisualSlotIdTriple;
  } | null> => {
    try {
      const subset = photos.slice(0, 15);
      const thumbs = await Promise.all(
        subset.map(async (photo, index) => {
          const thumb = await renderVisionThumbnailBase64(photo.url, 256);
          if (!thumb) return null;
          return {
            index,
            base64: thumb.base64,
            mimeType: thumb.mimeType,
          };
        })
      );

      const validThumbs = thumbs.filter(
        (t): t is { index: number; base64: string; mimeType: string } => t !== null
      );

      if (validThumbs.length <= 1) {
        return null;
      }

      const response = await fetch('/api/catalog/select-photos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          photos: validThumbs,
          isMoto: vehicle.bodyType === 'Moto',
        }),
      });

      if (response.status === 429) {
        rateLimited = true;
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
          retryAfterSeconds?: number;
        };
        const waitSec =
          typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
            ? data.retryAfterSeconds
            : 30;
        rateLimitBlockedUntil = Date.now() + waitSec * 1000;
        errorMsg = data.error || `Limite temporário atingido. Aguarde ${waitSec}s.`;
        return null;
      }

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        errorMsg = data.error || 'Não foi possível identificar as fotos visualmente.';
        return null;
      }

      const result = (await response.json()) as {
        exterior1Index?: number;
        exterior2Index?: number;
        dashboardIndex?: number;
      };

      const ext1Item =
        typeof result.exterior1Index === 'number' && result.exterior1Index >= 0
          ? subset[result.exterior1Index]
          : undefined;
      const ext2Item =
        typeof result.exterior2Index === 'number' && result.exterior2Index >= 0
          ? subset[result.exterior2Index]
          : undefined;
      const dashItem =
        typeof result.dashboardIndex === 'number' && result.dashboardIndex >= 0
          ? subset[result.dashboardIndex]
          : undefined;

      const triple: VisualPhotoTriple = [ext1Item?.url, ext2Item?.url, dashItem?.url];
      if (triple[0] || triple[1] || triple[2]) {
        const slotIds = saveVisualCatalogSelection(vehicle, triple, { manual: false });
        return { urls: triple, slotIds };
      }
      return null;
    } catch {
      errorMsg = 'Falha de conexão ao identificar as fotos pelas imagens.';
      return null;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, promise);
  const outcome = await promise;
  return {
    urls: outcome?.urls ?? null,
    slotIds: outcome?.slotIds ?? null,
    fromCache: false,
    rateLimited,
    error: errorMsg,
  };
}
