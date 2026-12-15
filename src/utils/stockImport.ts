import JSZip from 'jszip';
import type {
  BodyType,
  BrokerProfile,
  NegotiationPreference,
  TradeInVehicleType,
  Vehicle,
  VehiclePhoto,
  VehicleStatus,
} from '../types';
import { compressImageBlob } from '../data/photoAngles';
import { autoProtectPhotosBatch } from './photoPrivacy';

export interface CleanDealerStockVehicleInput {
  id?: unknown;
  brand?: unknown;
  model?: unknown;
  version?: unknown;
  year?: unknown;
  mileage?: unknown;
  transmission?: unknown;
  fuel?: unknown;
  color?: unknown;
  bodyType?: unknown;
  city?: unknown;
  highlights?: unknown;
  fipePrice?: unknown;
  listingPrice?: unknown;
  status?: unknown;
  hasInspection?: unknown;
  acceptsTradeIn?: unknown;
  negotiationPreference?: unknown;
  tradeInAcceptedTypes?: unknown;
  tradeInMaxValue?: unknown;
  createdAt?: unknown;
  photoPaths?: unknown;
  photoLabels?: unknown;
  imageUrl?: unknown;
  photos?: unknown;
}

export interface CleanDealerStockPayload {
  format?: unknown;
  vehicles?: unknown;
}

export interface StockImportProgress {
  phase: 'reading' | 'compressing' | 'done';
  currentVehicle: number;
  totalVehicles: number;
  currentTitle?: string;
}

export interface StockImportResult {
  vehicles: Vehicle[];
  totalInFile: number;
  importedCount: number;
  skippedDuplicates: number;
  skippedInvalid: number;
  missingPhotosCount: number;
  formatDetected: string;
}

const VALID_BODY_TYPES = new Set<BodyType>([
  'SUV',
  'Sedan',
  'Hatch',
  'Picape',
  'Caminhão',
  'Moto',
]);

const VALID_NEGOTIATION_PREFS = new Set<NegotiationPreference>([
  'troca_moto_carro',
  'somente_venda',
]);

const VALID_TRADE_TYPES = new Set<TradeInVehicleType>([
  'Moto ou Carro',
  'Somente Moto',
  'Somente Carro',
]);

// IndexedDB handles large catalogs cleanly; allow ~4.5 MB of photo data per vehicle
// so multi-photo imports stay crisp (HD 1440px) instead of blurring down to 560px.
const MAX_VEHICLE_PHOTO_BYTES = 4_500_000;

function asTrimmedString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

function asNonNegativeInt(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.round(num);
}

function normalizeTransmission(value: unknown): Vehicle['transmission'] {
  const raw = asTrimmedString(value).toLowerCase();
  if (raw.includes('cvt')) return 'CVT';
  if (raw.includes('manual') || raw === 'mt') return 'Manual';
  return 'Automático';
}

function normalizeFuel(value: unknown): Vehicle['fuel'] {
  const raw = asTrimmedString(value).toLowerCase();
  if (raw.includes('diesel')) return 'Diesel';
  if (raw.includes('híbrido') || raw.includes('hibrido') || raw.includes('hybrid') || raw.includes('elétrico') || raw.includes('eletrico')) {
    return 'Híbrido';
  }
  if (raw.includes('gasolina') && !raw.includes('flex')) return 'Gasolina';
  return 'Flex';
}

function normalizeBodyType(value: unknown): BodyType {
  const raw = asTrimmedString(value);
  if (VALID_BODY_TYPES.has(raw as BodyType)) return raw as BodyType;
  const lower = raw.toLowerCase();
  if (lower.includes('moto')) return 'Moto';
  if (lower.includes('picape') || lower.includes('pickup') || lower.includes('caminhonete')) return 'Picape';
  if (lower.includes('caminh')) return 'Caminhão';
  if (lower.includes('sedan') || lower.includes('sedã')) return 'Sedan';
  if (lower.includes('hatch')) return 'Hatch';
  return 'SUV';
}

function normalizeStatus(value: unknown): VehicleStatus {
  const raw = asTrimmedString(value).toLowerCase();
  if (raw === 'sold' || raw === 'vendido') return 'sold';
  return 'published';
}

function normalizeZipPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '')
    .replace(/^\/+/, '')
    .trim();
}

function inferImageMimeFromPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function getZipEntry(
  zip: JSZip,
  rawPath: string,
  rootPrefix: string
): JSZip.JSZipObject | null {
  const cleaned = normalizeZipPath(rawPath);
  if (!cleaned || cleaned.includes('..')) return null;

  const direct = zip.file(cleaned);
  if (direct && !direct.dir) return direct;

  if (rootPrefix) {
    const prefixed = zip.file(`${rootPrefix}${cleaned}`);
    if (prefixed && !prefixed.dir) return prefixed;
  }

  // Case-insensitive fallback match within archive
  const targetLower = cleaned.toLowerCase();
  const targetWithPrefixLower = rootPrefix ? `${rootPrefix}${cleaned}`.toLowerCase() : '';
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const lowerName = name.toLowerCase();
    if (lowerName === targetLower || (targetWithPrefixLower && lowerName === targetWithPrefixLower)) {
      return entry;
    }
  }

  return null;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Falha ao ler arquivo de imagem.'));
    };
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.readAsDataURL(blob);
  });
}

async function compressBlobToJpegDataUrl(
  blob: Blob,
  maxDimension: number,
  quality: number
): Promise<string> {
  // Preserve native JPEG bytes untouched when already small enough and readable
  if (blob.type === 'image/jpeg' && blob.size <= 420_000) {
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Falha ao decodificar JPEG.'));
        el.src = objectUrl;
      });
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (width > 0 && height > 0 && width <= maxDimension && height <= maxDimension) {
        return await blobToDataUrl(blob);
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  return compressImageBlob(blob, maxDimension, quality);
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

async function compressPhotosWithinBudget(
  rawSources: Array<{ blob?: Blob; url?: string; label: string }>,
  _totalVehicleCount: number,
  fastJsonBackup = false
): Promise<VehiclePhoto[]> {
  if (rawSources.length === 0) return [];

  // Fast path for pre-exported JSON backups: avoid decoding 500+ base64 images on mobile RAM
  if (fastJsonBackup) {
    const quickPhotos: VehiclePhoto[] = [];
    for (let i = 0; i < rawSources.length; i++) {
      const src = rawSources[i];
      if (!src.url) continue;
      if (src.url.startsWith('data:image/') && src.url.length <= 650_000) {
        quickPhotos.push({
          slotId: i === 0 ? 'capa-importada' : `foto-${String(i + 1).padStart(2, '0')}`,
          label: src.label || (i === 0 ? 'Foto Principal (Capa)' : `Foto ${i + 1}`),
          dataUrl: src.url,
        });
      }
    }
    if (quickPhotos.length > 0 && quickPhotos.length === rawSources.length) {
      return quickPhotos;
    }
  }

  // Keep crisp HD resolution (1440px, 88% JPEG quality) for showcase & zoom modal
  let maxDim = 1440;
  let quality = 0.88;

  const convertPass = async (dim: number, q: number): Promise<VehiclePhoto[]> => {
    const photos: VehiclePhoto[] = [];
    for (let i = 0; i < rawSources.length; i++) {
      const src = rawSources[i];
      const slotId = i === 0 ? 'capa-importada' : `foto-${String(i + 1).padStart(2, '0')}`;
      const label = src.label || (i === 0 ? 'Foto Principal (Capa)' : `Foto ${i + 1}`);

      if (src.blob) {
        try {
          const dataUrl = await compressBlobToJpegDataUrl(src.blob, dim, q);
          photos.push({ slotId, label, dataUrl });
        } catch {
          // Skip unreadable image file
        }
      } else if (src.url) {
        if (src.url.startsWith('data:image/')) {
          // Already compact JPEG dataUrl: keep directly when <= 380 KB
          if (src.url.startsWith('data:image/jpeg') && src.url.length <= 380_000) {
            photos.push({ slotId, label, dataUrl: src.url });
          } else {
            try {
              const blob = await dataUrlToBlob(src.url);
              const dataUrl = await compressBlobToJpegDataUrl(blob, dim, q);
              photos.push({ slotId, label, dataUrl });
            } catch {
              photos.push({ slotId, label, dataUrl: src.url });
            }
          }
        } else {
          photos.push({ slotId, label, dataUrl: src.url });
        }
      }
    }
    return photos;
  };

  let photos = await convertPass(maxDim, quality);
  let totalBytes = photos.reduce((sum, p) => sum + p.dataUrl.length, 0);

  // Only gently step down if a single vehicle has an unusually huge gallery (> 4.5 MB)
  if (totalBytes > MAX_VEHICLE_PHOTO_BYTES && rawSources.some((s) => s.blob || s.url?.startsWith('data:image/'))) {
    maxDim = 1200;
    quality = 0.82;
    photos = await convertPass(maxDim, quality);
    totalBytes = photos.reduce((sum, p) => sum + p.dataUrl.length, 0);

    if (totalBytes > MAX_VEHICLE_PHOTO_BYTES) {
      maxDim = 1024;
      quality = 0.78;
      photos = await convertPass(maxDim, quality);
    }
  }

  return photos;
}

async function applyDanielPlateStampToPhotos(
  photos: VehiclePhoto[],
  whatsappNumber: string,
  skipAiStamping = false
): Promise<{ photos: VehiclePhoto[]; rateLimited: boolean }> {
  if (photos.length === 0 || skipAiStamping) {
    return { photos, rateLimited: false };
  }

  const dataIndices: number[] = [];
  photos.forEach((photo, idx) => {
    if (typeof photo?.dataUrl === 'string' && photo.dataUrl.startsWith('data:image/')) {
      dataIndices.push(idx);
    }
  });

  if (dataIndices.length === 0) {
    return { photos, rateLimited: false };
  }

  try {
    const batch = await autoProtectPhotosBatch(
      dataIndices.map((idx) => ({
        sourceUrl: photos[idx].dataUrl,
        label: photos[idx].label,
      })),
      whatsappNumber,
      'Daniel'
    );

    const updated = [...photos];
    dataIndices.forEach((origIdx, resIdx) => {
      const res = batch.results[resIdx];
      if (res && (res.plateCount > 0 || res.contactCount > 0)) {
        updated[origIdx] = {
          ...updated[origIdx],
          dataUrl: res.publicDataUrl,
          originalDataUrl: res.originalDataUrl || updated[origIdx].dataUrl,
        };
      }
    });

    return {
      photos: updated,
      rateLimited: Boolean(batch.rateLimited),
    };
  } catch {
    return { photos, rateLimited: false };
  }
}

function isSafeImageReference(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) return true;
  if (trimmed.startsWith('/assets/')) return true;
  if (/^https:\/\//i.test(trimmed)) return true;
  return false;
}

function sanitizeImportedVehicle(
  raw: CleanDealerStockVehicleInput,
  index: number,
  profile: BrokerProfile,
  photos: VehiclePhoto[]
): Vehicle | null {
  const brand = asTrimmedString(raw.brand);
  const model = asTrimmedString(raw.model);
  if (!brand || !model) return null;

  const id = asTrimmedString(raw.id) || `veh-imp-${Date.now()}-${index + 1}`;
  const version = asTrimmedString(raw.version);
  const year = asNonNegativeInt(raw.year, new Date().getFullYear());
  const mileage = asNonNegativeInt(raw.mileage, 0);
  const transmission = normalizeTransmission(raw.transmission);
  const fuel = normalizeFuel(raw.fuel);
  const color = asTrimmedString(raw.color, 'Não informada');
  const bodyType = normalizeBodyType(raw.bodyType);
  const city = asTrimmedString(raw.city) || profile.city || 'Paraíso do Tocantins - TO';

  const highlights = Array.isArray(raw.highlights)
    ? raw.highlights
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean)
    : [];

  const fipePrice = asNonNegativeInt(raw.fipePrice, 0);
  const listingPrice = asNonNegativeInt(raw.listingPrice, fipePrice);
  const status = normalizeStatus(raw.status);
  const hasInspection = Boolean(raw.hasInspection);

  const rawPref = asTrimmedString(raw.negotiationPreference);
  const negotiationPreference: NegotiationPreference = VALID_NEGOTIATION_PREFS.has(
    rawPref as NegotiationPreference
  )
    ? (rawPref as NegotiationPreference)
    : raw.acceptsTradeIn === false
      ? 'somente_venda'
      : 'troca_moto_carro';

  const acceptsTradeIn =
    typeof raw.acceptsTradeIn === 'boolean'
      ? raw.acceptsTradeIn
      : negotiationPreference !== 'somente_venda';

  const rawTradeTypes = asTrimmedString(raw.tradeInAcceptedTypes);
  const tradeInAcceptedTypes: TradeInVehicleType | undefined = acceptsTradeIn
    ? VALID_TRADE_TYPES.has(rawTradeTypes as TradeInVehicleType)
      ? (rawTradeTypes as TradeInVehicleType)
      : 'Moto ou Carro'
    : undefined;

  const parsedTradeMax = asNonNegativeInt(raw.tradeInMaxValue, 0);
  const tradeInMaxValue = acceptsTradeIn && parsedTradeMax > 0 ? parsedTradeMax : undefined;

  const createdAtRaw = asTrimmedString(raw.createdAt);
  const createdAt = createdAtRaw || new Date().toISOString().slice(0, 10);

  const fallbackImage =
    photos[0]?.dataUrl ||
    (typeof raw.imageUrl === 'string' && isSafeImageReference(raw.imageUrl)
      ? raw.imageUrl.trim()
      : '');

  return {
    id,
    brand,
    model,
    version,
    year,
    mileage,
    transmission,
    fuel,
    color,
    bodyType,
    city,
    highlights,
    imageUrl: fallbackImage,
    photos: photos.length > 0 ? photos : undefined,
    // Keep imported records clean of any previous dealership name/contact/plate
    ownerName: `Estoque ${profile.brandName}`,
    ownerPhone: profile.whatsappNumber,
    fipePrice,
    listingPrice,
    commissionType: profile.defaultCommissionType,
    commissionValue: profile.defaultCommissionValue,
    status,
    hasInspection,
    acceptsTradeIn,
    negotiationPreference,
    tradeInAcceptedTypes,
    tradeInMaxValue,
    createdAt,
  };
}

function extractVehicleList(payload: unknown): {
  list: CleanDealerStockVehicleInput[];
  formatDetected: string;
} {
  if (Array.isArray(payload)) {
    return {
      list: payload as CleanDealerStockVehicleInput[],
      formatDetected: 'clean-dealer-stock-v1',
    };
  }
  if (payload && typeof payload === 'object') {
    const obj = payload as CleanDealerStockPayload;
    if (Array.isArray(obj.vehicles)) {
      return {
        list: obj.vehicles as CleanDealerStockVehicleInput[],
        formatDetected:
          typeof obj.format === 'string' && obj.format.trim()
            ? obj.format.trim()
            : 'clean-dealer-stock-v1',
      };
    }
  }
  throw new Error(
    'O arquivo JSON não contém uma lista "vehicles" válida no formato clean-dealer-stock-v1.'
  );
}

async function detectStockFileType(file: File): Promise<'zip' | 'json' | 'unknown'> {
  const lowerName = (file.name || '').toLowerCase().trim();
  const mime = (file.type || '').toLowerCase();

  // Inspect header bytes first so files renamed/stripped by WhatsApp/iOS/Android always work
  try {
    const headBytes = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    if (headBytes.length >= 2 && headBytes[0] === 0x50 && headBytes[1] === 0x4b) {
      return 'zip';
    }
    const headText = new TextDecoder('utf-8', { fatal: false }).decode(headBytes).replace(/^\uFEFF/, '').trimStart();
    if (headText.startsWith('{') || headText.startsWith('[')) {
      return 'json';
    }
  } catch {
    // Fallback to filename/MIME below
  }

  if (
    lowerName.endsWith('.zip') ||
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed'
  ) {
    return 'zip';
  }
  if (lowerName.endsWith('.json') || mime === 'application/json' || mime === 'text/json') {
    return 'json';
  }
  return 'unknown';
}

export async function parseCleanDealerStockFile(params: {
  file: File;
  existingIds: Set<string>;
  profile: BrokerProfile;
  includeExistingForPhotoRefresh?: boolean;
  onProgress?: (progress: StockImportProgress) => void;
}): Promise<StockImportResult> {
  const { file, existingIds, profile, includeExistingForPhotoRefresh = false, onProgress } = params;
  const detectedType = await detectStockFileType(file);
  if (detectedType === 'unknown') {
    throw new Error('Selecione um arquivo .zip (pacote completo) ou .json exportado do estoque.');
  }
  const isZip = detectedType === 'zip';

  onProgress?.({ phase: 'reading', currentVehicle: 0, totalVehicles: 0 });

  let zip: JSZip | null = null;
  let zipRootPrefix = '';
  let parsedPayload: unknown;

  if (isZip) {
    zip = await JSZip.loadAsync(file);

    // Prefer exact root estoque-sem-marca.json, fallback to single-folder nested archive if needed
    let manifestEntry = zip.file('estoque-sem-marca.json');
    if (!manifestEntry || manifestEntry.dir) {
      const nestedMatch = Object.entries(zip.files).find(([name, entry]) => {
        if (entry.dir) return false;
        if (name.startsWith('__MACOSX/')) return false;
        return name.toLowerCase().endsWith('/estoque-sem-marca.json');
      });
      if (nestedMatch) {
        manifestEntry = nestedMatch[1];
        const idx = nestedMatch[0].toLowerCase().lastIndexOf('estoque-sem-marca.json');
        zipRootPrefix = nestedMatch[0].slice(0, idx);
      }
    }

    if (!manifestEntry) {
      throw new Error(
        'Arquivo estoque-sem-marca.json não encontrado na raiz do pacote .zip.'
      );
    }

    const manifestText = await manifestEntry.async('string');
    try {
      parsedPayload = JSON.parse(manifestText);
    } catch {
      throw new Error('O arquivo estoque-sem-marca.json dentro do .zip está inválido.');
    }
  } else {
    const jsonText = await file.text();
    try {
      parsedPayload = JSON.parse(jsonText);
    } catch {
      throw new Error('O arquivo .json selecionado não contém JSON válido.');
    }
  }

  const { list, formatDetected } = extractVehicleList(parsedPayload);
  const isBackupJson = !isZip && formatDetected.toLowerCase().startsWith('clean-dealer-stock');
  const seenBatchIds = new Set<string>(includeExistingForPhotoRefresh ? [] : existingIds);

  const importedVehicles: Vehicle[] = [];
  let skippedDuplicates = 0;
  let skippedInvalid = 0;
  let missingPhotosCount = 0;
  let hitPlateRateLimit = false;

  for (let i = 0; i < list.length; i++) {
    if (i > 0 && i % 5 === 0) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const raw = list[i];
    if (!raw || typeof raw !== 'object') {
      skippedInvalid += 1;
      continue;
    }

    const rawId = asTrimmedString(raw.id);
    if (rawId && seenBatchIds.has(rawId)) {
      skippedDuplicates += 1;
      continue;
    }

    const brand = asTrimmedString(raw.brand);
    const model = asTrimmedString(raw.model);
    if (!brand || !model) {
      skippedInvalid += 1;
      continue;
    }

    onProgress?.({
      phase: 'compressing',
      currentVehicle: i + 1,
      totalVehicles: list.length,
      currentTitle: `${brand} ${model}`.trim(),
    });

    const photoPaths = Array.isArray(raw.photoPaths)
      ? raw.photoPaths.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
      : [];
    const photoLabels = Array.isArray(raw.photoLabels)
      ? raw.photoLabels.map((l) => (typeof l === 'string' ? l.trim() : ''))
      : [];

    const rawPhotoSources: Array<{ blob?: Blob; url?: string; label: string }> = [];

    if (zip && photoPaths.length > 0) {
      for (let pIdx = 0; pIdx < photoPaths.length; pIdx++) {
        const photoPath = photoPaths[pIdx];
        const label =
          photoLabels[pIdx] || (pIdx === 0 ? 'Foto Principal (Capa)' : `Foto ${pIdx + 1}`);
        const entry = getZipEntry(zip, photoPath, zipRootPrefix);
        if (!entry) {
          missingPhotosCount += 1;
          continue;
        }
        const rawBlob = await entry.async('blob');
        const mime = inferImageMimeFromPath(photoPath);
        const typedBlob = rawBlob.type ? rawBlob : new Blob([rawBlob], { type: mime });
        rawPhotoSources.push({
          blob: typedBlob,
          label,
        });
      }
    } else if (!zip) {
      // Support JSON-only import with inline photos array, data/https/asset photoPaths, or imageUrl
      if (Array.isArray(raw.photos) && raw.photos.length > 0) {
        for (let pIdx = 0; pIdx < raw.photos.length; pIdx++) {
          const item = raw.photos[pIdx] as Record<string, unknown> | null;
          if (!item || typeof item !== 'object') continue;
          const url = asTrimmedString(item.dataUrl || item.url);
          if (!isSafeImageReference(url)) continue;
          const label =
            asTrimmedString(item.label) ||
            photoLabels[pIdx] ||
            (pIdx === 0 ? 'Foto Principal (Capa)' : `Foto ${pIdx + 1}`);
          rawPhotoSources.push({ url, label });
        }
      }
      if (rawPhotoSources.length === 0 && photoPaths.length > 0) {
        for (let pIdx = 0; pIdx < photoPaths.length; pIdx++) {
          const pathOrUrl = photoPaths[pIdx].trim();
          const label =
            photoLabels[pIdx] || (pIdx === 0 ? 'Foto Principal (Capa)' : `Foto ${pIdx + 1}`);
          if (isSafeImageReference(pathOrUrl)) {
            rawPhotoSources.push({ url: pathOrUrl, label });
          } else {
            missingPhotosCount += 1;
          }
        }
      }
      if (rawPhotoSources.length === 0 && typeof raw.imageUrl === 'string' && isSafeImageReference(raw.imageUrl)) {
        rawPhotoSources.push({
          url: raw.imageUrl.trim(),
          label: photoLabels[0] || 'Foto Principal (Capa)',
        });
      }
    }

    const compressedPhotos = await compressPhotosWithinBudget(
      rawPhotoSources,
      list.length,
      isBackupJson
    );
    const stampOutcome = await applyDanielPlateStampToPhotos(
      compressedPhotos,
      profile.whatsappNumber,
      hitPlateRateLimit || isBackupJson
    );
    if (stampOutcome.rateLimited) {
      hitPlateRateLimit = true;
    }
    const vehicle = sanitizeImportedVehicle(raw, i, profile, stampOutcome.photos);

    if (!vehicle) {
      skippedInvalid += 1;
      continue;
    }

    seenBatchIds.add(vehicle.id);
    importedVehicles.push(vehicle);
  }

  onProgress?.({
    phase: 'done',
    currentVehicle: list.length,
    totalVehicles: list.length,
  });

  return {
    vehicles: importedVehicles,
    totalInFile: list.length,
    importedCount: importedVehicles.length,
    skippedDuplicates,
    skippedInvalid,
    missingPhotosCount,
    formatDetected,
  };
}
