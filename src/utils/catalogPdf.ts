import { jsPDF } from 'jspdf';
import type { BrokerProfile, Vehicle, VehiclePhoto } from '../types';
import {
  buildWhatsAppHref,
  calculateListingPrice,
  formatListingPrice,
  formatMileage,
  inferVehicleCompleteness,
} from './formatters';
import {
  getCachedVisualCatalogSelection,
  identifyCatalogPhotosVisually,
} from './catalogPhotoVision';

export type CatalogPhotoOverrides = Record<
  string,
  [string | undefined, string | undefined, string | undefined]
>;

interface RawPhotoCandidate {
  slotId: string;
  label: string;
  url: string;
  index: number;
}

function toPdfSafeText(input: string): string {
  return (input || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/[•●▪]/g, '·')
    .replace(/[—–]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function loadPdfImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar imagem'));
    img.src = src;
  });
}

interface NaturalJpegResult {
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Converts an image to JPEG preserving its EXACT natural aspect ratio (natW / natH).
 * Never stretches, squishes, or forces an artificial aspect ratio onto the photo.
 */
async function renderNaturalAspectJpeg(
  src: string,
  maxDimension: number,
  quality: number
): Promise<NaturalJpegResult | null> {
  try {
    const img = await loadPdfImage(src);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;

    const scale = Math.min(1, maxDimension / Math.max(natW, natH));
    const outW = Math.max(1, Math.round(natW * scale));
    const outH = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // White backdrop for any transparent PNG source
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, outW, outH);

    return {
      dataUrl: canvas.toDataURL('image/jpeg', quality),
      width: outW,
      height: outH,
    };
  } catch {
    return null;
  }
}

/**
 * Draws a photo inside a PDF slot with mathematically 1:1 natural aspect ratio
 * (drawW / drawH === image.width / image.height) so photos are never squished or cropped.
 */
function drawNaturalPhotoInSlot(params: {
  doc: jsPDF;
  jpeg: NaturalJpegResult | null;
  slotX: number;
  slotY: number;
  slotW: number;
  slotH: number;
  badgeText: string;
}) {
  const { doc, jpeg, slotX, slotY, slotW, slotH, badgeText } = params;

  // Clean light frame
  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.setLineWidth(0.35);
  doc.roundedRect(slotX, slotY, slotW, slotH, 2.5, 2.5, 'FD');

  if (jpeg) {
    const pad = 1.2;
    const availW = slotW - pad * 2;
    const availH = slotH - pad * 2;
    const fitScale = Math.min(availW / jpeg.width, availH / jpeg.height);
    const drawW = jpeg.width * fitScale;
    const drawH = jpeg.height * fitScale;
    const drawX = slotX + pad + (availW - drawW) / 2;
    const drawY = slotY + pad + (availH - drawH) / 2;

    doc.addImage(jpeg.dataUrl, 'JPEG', drawX, drawY, drawW, drawH, undefined, 'FAST');

    // Subtle top-left pill badge so the vehicle stays completely unobstructed
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    const labelW = Math.min(slotW - 6, doc.getTextWidth(badgeText) + 6);
    const labelH = 5.4;
    const labelX = slotX + 2.2;
    const labelY = slotY + 2.2;

    doc.setFillColor(15, 23, 42); // slate-950
    doc.roundedRect(labelX, labelY, labelW, labelH, 1.4, 1.4, 'F');
    doc.setTextColor(255, 255, 255);
    doc.text(badgeText, labelX + labelW / 2, labelY + 3.8, { align: 'center' });
  } else {
    doc.setTextColor(148, 163, 184);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('Sem foto disponível', slotX + slotW / 2, slotY + slotH / 2 + 1, {
      align: 'center',
    });
  }
}

// Odometer / speedometer close-ups (demoted so full dashboard always wins over hodômetro/km)
const ODOMETER_CLOSEUP_REGEX =
  /hod[oô]metro|od[oô]metro|veloc[ií]metro|quilometragem|painel\s+de\s+instrumentos|\b\d{1,3}\.\d{3}\s*km\b|(?<![a-z])km(?![a-z])/i;

// Full dashboard / steering wheel / multimedia console view (painel inteiro do carro)
const FULL_DASHBOARD_REGEX =
  /painel-completo|painel\s*completo|painel\s*inteiro|painel|volante|multim[ií]dia|cockpit|console|c[aâ]mbio|dire[cç][aã]o/i;

// Broader interior / cabin match (used to keep interior out of exterior slots and as fallback before odometer)
const INTERIOR_OR_CABIN_REGEX =
  /interior|banco|estofamento|cabine|porta-?comandos|comandos|teto\s*solar|interna/i;

// Non-exterior detail photos (engine, trunk, docs, wheel closeups)
const NON_EXTERIOR_DETAIL_REGEX =
  /motor|porta-?malas|documento|chassi|etiqueta|detalhe|chave|manual|roda|pneu/i;

const GENERIC_IMPORTED_LABEL_REGEX =
  /^(foto\s*\d+|foto\s*principal(\s*\(capa\))?|foto\s*do\s*ve[ií]culo|capa)$/i;

function getRawVehiclePhotos(vehicle: Vehicle): RawPhotoCandidate[] {
  const seen = new Set<string>();
  const items: RawPhotoCandidate[] = [];

  if (Array.isArray(vehicle.photos) && vehicle.photos.length > 0) {
    for (const photo of vehicle.photos) {
      if (photo.dataUrl && !seen.has(photo.dataUrl)) {
        seen.add(photo.dataUrl);
        items.push({
          slotId: (photo.slotId || '').toLowerCase(),
          label: photo.label || '',
          url: photo.dataUrl,
          index: items.length,
        });
      }
    }
  }

  if (items.length === 0 && typeof vehicle.imageUrl === 'string' && vehicle.imageUrl) {
    items.push({
      slotId: 'capa',
      label: 'Foto principal',
      url: vehicle.imageUrl,
      index: 0,
    });
  }

  return items;
}

function combinedPhotoMeta(p: RawPhotoCandidate): string {
  const urlHint = p.url.startsWith('data:') ? '' : p.url.split('?')[0].split('/').pop() || '';
  return `${p.slotId} ${p.label} ${urlHint}`.toLowerCase();
}

function isOdometerCloseup(p: RawPhotoCandidate): boolean {
  return ODOMETER_CLOSEUP_REGEX.test(combinedPhotoMeta(p));
}

function isFullDashboard(p: RawPhotoCandidate): boolean {
  const meta = combinedPhotoMeta(p);
  return FULL_DASHBOARD_REGEX.test(meta) && !ODOMETER_CLOSEUP_REGEX.test(meta);
}

function isInteriorOrCabin(p: RawPhotoCandidate): boolean {
  const meta = combinedPhotoMeta(p);
  return (
    FULL_DASHBOARD_REGEX.test(meta) ||
    ODOMETER_CLOSEUP_REGEX.test(meta) ||
    INTERIOR_OR_CABIN_REGEX.test(meta)
  );
}

function isNonExterior(p: RawPhotoCandidate): boolean {
  const meta = combinedPhotoMeta(p);
  return isInteriorOrCabin(p) || NON_EXTERIOR_DETAIL_REGEX.test(meta);
}

/**
 * Scores how good a second exterior photo is as a DIFFERENT ANGLE compared to firstExt.
 * Prioritizes opposite/diagonal angles (e.g. Traseira 3/4 Direita or Lateral Esquerda vs Dianteira 3/4 Esquerda).
 */
function scoreSecondExteriorAngle(
  candidate: RawPhotoCandidate,
  firstExt: RawPhotoCandidate
): number {
  const cMeta = combinedPhotoMeta(candidate);
  const fMeta = combinedPhotoMeta(firstExt);
  let score = 0;

  // Strongly prefer rear 3/4 or opposite side if first photo is front/left
  const firstIsFront = /dianteir|frente|capa/i.test(fMeta);
  const firstIsLeft = /esquerd/i.test(fMeta);
  const firstIsRight = /direit/i.test(fMeta);

  if (firstIsFront && /traseir/i.test(cMeta)) score += 40;
  if (firstIsFront && /lateral/i.test(cMeta)) score += 30;
  if (firstIsLeft && /direit/i.test(cMeta)) score += 25;
  if (firstIsRight && /esquerd/i.test(cMeta)) score += 25;

  // Diagonal 3/4 or lateral profiles showcase the body much better than a straight-on crop
  if (/3\/4|diagonal|lateral|perfil/i.test(cMeta)) score += 20;
  if (/dianteira-direita|traseira-direita|traseira-esquerda|moto-lateral-esquerda|moto-traseira/i.test(cMeta)) {
    score += 18;
  }

  // Avoid picking straight-front if first photo is already front 3/4
  if (firstIsFront && /frente-reta|^frente$/i.test(cMeta)) score -= 10;

  return score;
}

/**
 * Picks exactly 3 tailored photos for each vehicle in the catalog:
 * 1. Externa 1 — main exterior view
 * 2. Externa 2 — second exterior view from a clearly different angle
 * 3. Painel — full dashboard view (painel inteiro, strictly prioritized over odometer close-ups and seats)
 *
 * Also honors optional manual per-slot overrides selected by the broker in the preview modal.
 */
export function pickCatalogPdfPhotos(
  vehicle: Vehicle,
  overrides?: [string | undefined, string | undefined, string | undefined]
): VehiclePhoto[] {
  const allPhotos = getRawVehiclePhotos(vehicle);
  if (allPhotos.length === 0) return [];

  const areLabelsMostlyGeneric =
    allPhotos.length >= 4 &&
    allPhotos.every((p) => !p.label || GENERIC_IMPORTED_LABEL_REGEX.test(p.label.trim()));

  // 1. First exterior photo (main angle)
  const firstExt = allPhotos.find((p) => !isNonExterior(p)) || allPhotos[0];

  // 2. Full Dashboard photo (PAINEL INTEIRO — strictly excludes odometer/hodômetro close-ups!)
  let dashPhoto: RawPhotoCandidate | undefined =
    // Tier 1a: explicit full dashboard slot/label ("painel-completo", "painel inteiro", "painel e multimídia")
    allPhotos.find(
      (p) =>
        p.url !== firstExt.url &&
        !isOdometerCloseup(p) &&
        /painel-completo|painel\s*completo|painel\s*inteiro|painel,\s*multim|painel\s*digital/i.test(
          combinedPhotoMeta(p)
        )
    ) ||
    // Tier 1b: any dashboard / steering / multimedia photo that is NOT an odometer close-up
    allPhotos.find((p) => p.url !== firstExt.url && isFullDashboard(p)) ||
    allPhotos.find((p) => isFullDashboard(p));

  // Tier 2: For generic imported dealer galleries ("Foto 1..N"), exterior walkaround comes first,
  // FULL DASHBOARD comes right after (~60% of the gallery), and odometer close-up is usually last.
  if (!dashPhoto && areLabelsMostlyGeneric && allPhotos.length >= 5) {
    const fullDashGuessIdx = Math.min(
      allPhotos.length - 2,
      Math.max(2, Math.floor(allPhotos.length * 0.6))
    );
    if (allPhotos[fullDashGuessIdx] && allPhotos[fullDashGuessIdx].url !== firstExt.url) {
      dashPhoto = allPhotos[fullDashGuessIdx];
    }
  }

  // Tier 3: Front cabin / interior photo (still excluding odometer close-ups)
  if (!dashPhoto) {
    dashPhoto = allPhotos.find(
      (p) =>
        p.url !== firstExt.url &&
        !isOdometerCloseup(p) &&
        INTERIOR_OR_CABIN_REGEX.test(combinedPhotoMeta(p))
    );
  }

  // Tier 4: Odometer close-up ONLY if there is no full dashboard or interior photo (e.g. motorcycles)
  if (!dashPhoto) {
    dashPhoto = allPhotos.find((p) => p.url !== firstExt.url && isOdometerCloseup(p));
  }

  // 3. Second exterior photo from a DIFFERENT angle than Externa 1
  const exteriorCandidates = allPhotos.filter(
    (p) => p.url !== firstExt.url && (!dashPhoto || p.url !== dashPhoto.url) && !isNonExterior(p)
  );

  let secondExt: RawPhotoCandidate | undefined;
  if (exteriorCandidates.length > 0) {
    if (areLabelsMostlyGeneric && allPhotos.length >= 6) {
      // For imported dealer galleries (exterior walkaround in first ~5 photos),
      // jump ahead to photo 3 or 4 (opposite/rear 3/4 angle) instead of adjacent front photo 2.
      const angleJumpIdx = Math.min(
        exteriorCandidates.length - 1,
        Math.max(1, Math.floor(allPhotos.length * 0.35) - 1)
      );
      secondExt = exteriorCandidates[angleJumpIdx];
    } else {
      // Score labeled angles to guarantee a distinct exterior angle (e.g. rear 3/4 or opposite side)
      secondExt = [...exteriorCandidates].sort(
        (a, b) =>
          scoreSecondExteriorAngle(b, firstExt) - scoreSecondExteriorAngle(a, firstExt)
      )[0];
    }
  }

  if (!secondExt) {
    secondExt =
      allPhotos.find(
        (p) => p.url !== firstExt.url && (!dashPhoto || p.url !== dashPhoto.url) && !isInteriorOrCabin(p)
      ) ||
      allPhotos.find((p) => p.url !== firstExt.url && (!dashPhoto || p.url !== dashPhoto.url));
  }

  // Final fallback for dashPhoto if vehicle has only 3 photos with no interior labels
  if (!dashPhoto) {
    dashPhoto = allPhotos.find(
      (p) => p.url !== firstExt.url && (!secondExt || p.url !== secondExt.url)
    );
  }

  const slotDefaults: [RawPhotoCandidate | undefined, RawPhotoCandidate | undefined, RawPhotoCandidate | undefined] = [
    firstExt,
    secondExt,
    dashPhoto,
  ];

  const cachedVisual = getCachedVisualCatalogSelection(vehicle);
  const slotLabels: [string, string, string] = ['Externa 1', 'Externa 2', 'Painel'];
  const urlBySlotId = new Map<string, string>();
  for (const p of allPhotos) {
    if (p.slotId && !urlBySlotId.has(p.slotId)) {
      urlBySlotId.set(p.slotId, p.url);
    }
  }

  const usedUrls = new Set<string>();
  const result: VehiclePhoto[] = [];
  for (let idx = 0; idx < 3; idx++) {
    const overrideUrl = overrides?.[idx];
    const persistedSlotId = vehicle.catalogPhotoSlotIds?.[idx]?.toLowerCase();
    const persistedUrl = persistedSlotId ? urlBySlotId.get(persistedSlotId) : undefined;
    const visualUrl = cachedVisual?.[idx];
    const fallbackUrl = slotDefaults[idx]?.url;

    const pickValid = (candidate: string | undefined): string | undefined =>
      candidate && allPhotos.some((p) => p.url === candidate) ? candidate : undefined;

    let resolvedUrl =
      pickValid(overrideUrl) ||
      (pickValid(persistedUrl) && !usedUrls.has(persistedUrl!) ? persistedUrl : undefined) ||
      (pickValid(visualUrl) && !usedUrls.has(visualUrl!) ? visualUrl : undefined) ||
      (pickValid(fallbackUrl) && !usedUrls.has(fallbackUrl!) ? fallbackUrl : undefined);

    // If visual or fallback collided with an already-used slot, pick next unused photo
    if (!resolvedUrl) {
      resolvedUrl = allPhotos.find((p) => !usedUrls.has(p.url))?.url;
    }

    if (resolvedUrl) {
      usedUrls.add(resolvedUrl);
      result.push({
        slotId: `pdf-${idx}`,
        label: slotLabels[idx],
        dataUrl: resolvedUrl,
      });
    }
  }

  return result;
}

export interface VehicleCatalogDetails {
  /** Compact equipment tags joined cleanly (Ar-condicionado, Direção hidráulica, Vidros elétricos, etc.) */
  equipmentTags: string[];
  /** Additional descriptive sentences from highlights */
  extraDescriptions: string[];
  /** Always-visible financing & credit card headline */
  financingHeadline: string;
  /** Secondary conditions line (documents ready to transfer + trade-in / approval) */
  conditionsSubline: string;
}

const GENERIC_FINANCING_LINE_REGEX =
  /^(analisamos\s+trocas\s+e\s+financiamos|financiamos|aceita\s+troca|somente\s+venda)$/i;

export function buildVehicleCatalogDetails(vehicle: Vehicle): VehicleCatalogDetails {
  const equipmentTags: string[] = [];
  const extraDescriptions: string[] = [];
  const seenLower = new Set<string>();

  const pushUniqueTag = (raw: string) => {
    const clean = toPdfSafeText(raw);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seenLower.has(key) || GENERIC_FINANCING_LINE_REGEX.test(clean)) return;
    seenLower.add(key);
    equipmentTags.push(clean);
  };

  for (const h of vehicle.highlights || []) {
    const clean = toPdfSafeText(h);
    if (!clean || GENERIC_FINANCING_LINE_REGEX.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seenLower.has(key)) continue;

    // Split comma- or semicolon-separated short option lists into crisp individual tags
    if (clean.length <= 120 && (clean.includes(',') || clean.includes(';')) && !/\.\s/.test(clean)) {
      const parts = clean
        .split(/[,;]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length >= 2 && parts.every((p) => p.length <= 44)) {
        parts.forEach(pushUniqueTag);
        continue;
      }
    }

    seenLower.add(key);
    if (clean.length <= 44) {
      equipmentTags.push(clean);
    } else {
      extraDescriptions.push(clean);
    }
  }

  // Always ensure key basic specs / documentation are present when highlights are sparse
  const allCombinedText = [...equipmentTags, ...extraDescriptions].join(' ').toLowerCase();
  if (!/document|transfer/i.test(allCombinedText)) {
    equipmentTags.push('Documentos em dia, só transferir');
  }
  if (vehicle.hasInspection && !/laudo|cautelar/i.test(allCombinedText)) {
    equipmentTags.push('Laudo cautelar aprovado');
  }

  // Fallback descriptive tags for cars with almost no highlights filled yet
  if (equipmentTags.length <= 1 && extraDescriptions.length === 0) {
    const completeness = inferVehicleCompleteness(vehicle);
    if (vehicle.bodyType !== 'Moto' && completeness === 'completo') {
      pushUniqueTag('Completo');
    }
    if (vehicle.transmission) {
      pushUniqueTag(`Câmbio ${vehicle.transmission}`);
    }
    if (vehicle.fuel) {
      pushUniqueTag(vehicle.fuel);
    }
  }

  const financingHeadline =
    'Financiamos em até 60x  ·  Facilitamos entrada no cartão de crédito em até 12x';
  const conditionsSubline = vehicle.acceptsTradeIn
    ? 'Documentos em dia, só transferir  ·  Analisamos trocas sob avaliação'
    : 'Documentos em dia, só transferir  ·  Aprovação facilitada pelo WhatsApp';

  return {
    equipmentTags: equipmentTags.slice(0, 14),
    extraDescriptions: extraDescriptions.slice(0, 3),
    financingHeadline,
    conditionsSubline,
  };
}

export function buildVehicleCatalogBullets(vehicle: Vehicle): string[] {
  const details = buildVehicleCatalogDetails(vehicle);
  const bullets: string[] = [];
  if (details.equipmentTags.length > 0) {
    bullets.push(`Contém: ${details.equipmentTags.join(' · ')}`);
  }
  for (const desc of details.extraDescriptions) {
    bullets.push(desc);
  }
  return bullets;
}

export async function buildVehicleCatalogPdf(params: {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  filterLabel?: string;
  photoOverrides?: CatalogPhotoOverrides;
  useVisualSelection?: boolean;
  onEnsureVehiclePhotos?: (vehicleId: string) => void | Promise<unknown>;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ file: File; pageCount: number; vehicleCount: number }> {
  const {
    vehicles,
    profile,
    filterLabel,
    photoOverrides,
    useVisualSelection = true,
    onEnsureVehiclePhotos,
    onProgress,
  } = params;
  const list = vehicles.filter((v) => v.status !== 'sold');
  if (list.length === 0) {
    throw new Error('Nenhum veículo disponível para montar o catálogo em PDF.');
  }

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 10;
  const contentW = pageW - marginX * 2; // 190mm
  const totalPages = list.length;
  const brandTitle = toPdfSafeText(profile.brandName || 'USADO FÁCIL Paraíso-TO e Vale do Araguaia');
  const cityLabel = toPdfSafeText(profile.city || 'Paraíso-TO e Vale do Araguaia');
  const waNumber = toPdfSafeText(profile.whatsappNumber || '(66) 99680-9480');

  const drawPageChrome = (pageNumber: number) => {
    // Top Header Band (25mm)
    doc.setFillColor(15, 23, 42); // slate-950
    doc.rect(0, 0, pageW, 25, 'F');
    doc.setFillColor(16, 185, 129); // emerald-500 accent
    doc.rect(0, 25, pageW, 1.4, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.text(brandTitle, marginX, 10.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    const subtitleParts = [
      'Catálogo de Estoque · Financiamos e facilitamos entrada no cartão em até 12x',
      `${list.length} veículo${list.length === 1 ? '' : 's'}`,
      filterLabel ? toPdfSafeText(filterLabel) : '',
    ].filter(Boolean);
    doc.text(subtitleParts.join('  ·  '), marginX, 18);

    // Header clickable WhatsApp pill on top right
    const headerWaW = 50;
    const headerWaH = 11;
    const headerWaX = pageW - marginX - headerWaW;
    const headerWaY = 7;
    doc.setFillColor(5, 150, 105);
    doc.roundedRect(headerWaX, headerWaY, headerWaW, headerWaH, 2, 2, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(`WhatsApp: ${waNumber}`, headerWaX + headerWaW / 2, headerWaY + 7.1, {
      align: 'center',
    });
    doc.link(headerWaX, headerWaY, headerWaW, headerWaH, {
      url: buildWhatsAppHref(
        profile.whatsappNumber,
        `Olá! Vi o catálogo em PDF da ${profile.brandName} e gostaria de atendimento.`
      ),
    });

    // Bottom Footer
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(marginX, pageH - 11, pageW - marginX, pageH - 11);

    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(
      `${cityLabel} · Toque no botão verde do veículo para falar no WhatsApp`,
      marginX,
      pageH - 6.2
    );
    doc.setFont('helvetica', 'bold');
    doc.text(`Pág. ${pageNumber}/${totalPages}`, pageW - marginX, pageH - 6.2, {
      align: 'right',
    });
  };

  let hitVisionRateLimit = false;

  for (let i = 0; i < list.length; i++) {
    let vehicle = list[i];
    const pageNumber = i + 1;

    // Hydrate lazy-loaded cloud gallery if this vehicle only has its cover photo loaded so far
    if (
      onEnsureVehiclePhotos &&
      !vehicle.cloudGalleryLoaded &&
      (vehicle.photos?.length ?? 0) <= 1
    ) {
      try {
        const hydrated = await onEnsureVehiclePhotos(vehicle.id);
        if (hydrated && typeof hydrated === 'object' && 'id' in (hydrated as Vehicle)) {
          vehicle = hydrated as Vehicle;
        }
      } catch {
        // Keep current vehicle if cloud hydration fails
      }
    }

    // Visually classify actual images (not filenames) when not yet cached and not fully overridden
    const manualSlots = photoOverrides?.[vehicle.id];
    const hasAllManualSlots = Boolean(manualSlots?.[0] && manualSlots?.[1] && manualSlots?.[2]);
    if (
      useVisualSelection &&
      !hitVisionRateLimit &&
      !hasAllManualSlots &&
      !vehicle.catalogPhotosLocked &&
      !(vehicle.catalogPhotoSlotIds && vehicle.catalogPhotoSlotIds.filter(Boolean).length >= 2) &&
      (vehicle.photos?.length ?? 0) >= 2 &&
      !getCachedVisualCatalogSelection(vehicle)
    ) {
      const visionOutcome = await identifyCatalogPhotosVisually(vehicle);
      if (visionOutcome.rateLimited) {
        hitVisionRateLimit = true;
      }
    }

    if (i > 0) {
      doc.addPage();
    }
    drawPageChrome(pageNumber);
    onProgress?.(i + 1, list.length);

    const cardX = marginX;
    const cardY = 29;
    const cardW = contentW; // 190mm
    const cardH = 254; // ends at 283mm

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.4);
    doc.roundedRect(cardX, cardY, cardW, cardH, 4, 4, 'FD');

    const pdfPhotos = pickCatalogPdfPhotos(vehicle, photoOverrides?.[vehicle.id]);
    const innerPad = 6;
    const innerX = cardX + innerPad; // 16mm
    const innerW = cardW - innerPad * 2; // 178mm

    // PHOTO 1 (HERO TOP — Externa 1, natural aspect ratio preserved)
    const heroY = cardY + 5; // 34mm
    const heroH = 78; // 178 x 78mm
    const heroJpeg = pdfPhotos[0]
      ? await renderNaturalAspectJpeg(pdfPhotos[0].dataUrl, 1100, 0.84)
      : null;

    drawNaturalPhotoInSlot({
      doc,
      jpeg: heroJpeg,
      slotX: innerX,
      slotY: heroY,
      slotW: innerW,
      slotH: heroH,
      badgeText: pdfPhotos[0]?.label || 'Externa 1',
    });

    // PHOTOS 2 & 3 (LARGE SIDE-BY-SIDE ROW BELOW — Externa 2 + Painel, natural aspect ratio preserved)
    const row2Gap = 4;
    const row2Y = heroY + heroH + 3; // 115mm
    const colW = (innerW - row2Gap) / 2; // 87mm
    const colH = 56; // 87 x 56mm (ratio 1.55, ideal for landscape car photos with zero distortion)

    const [jpeg2, jpeg3] = await Promise.all([
      pdfPhotos[1] ? renderNaturalAspectJpeg(pdfPhotos[1].dataUrl, 900, 0.82) : Promise.resolve(null),
      pdfPhotos[2] ? renderNaturalAspectJpeg(pdfPhotos[2].dataUrl, 900, 0.82) : Promise.resolve(null),
    ]);

    drawNaturalPhotoInSlot({
      doc,
      jpeg: jpeg2,
      slotX: innerX,
      slotY: row2Y,
      slotW: colW,
      slotH: colH,
      badgeText: pdfPhotos[1]?.label || 'Externa 2',
    });

    drawNaturalPhotoInSlot({
      doc,
      jpeg: jpeg3,
      slotX: innerX + colW + row2Gap,
      slotY: row2Y,
      slotW: colW,
      slotH: colH,
      badgeText: pdfPhotos[2]?.label || 'Painel',
    });

    // DETAILS, EQUIPMENT, FINANCING BOX & CTA BELOW PHOTOS
    const btnX = innerX;
    const btnH = 13.5;
    const btnY = cardY + cardH - btnH - 4.5; // 265mm
    const btnW = innerW;

    const finBoxH = 15.5;
    const finBoxY = btnY - finBoxH - 3.5; // 246mm

    let cursorY = row2Y + colH + 7.5; // ~178.5mm

    const isMoto = vehicle.bodyType === 'Moto';
    const completeness = inferVehicleCompleteness(vehicle);
    const completenessLabel =
      completeness === 'completo'
        ? isMoto
          ? 'Completa'
          : 'Completo'
        : isMoto
          ? 'Básica'
          : 'Básico';

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(29, 78, 216); // blue-700
    const metaLine = toPdfSafeText(
      `${vehicle.brand.toUpperCase()} · ANO ${vehicle.year} · ${vehicle.bodyType.toUpperCase()} · ${completenessLabel.toUpperCase()}`
    );
    doc.text(metaLine, innerX, cursorY);
    cursorY += 6.5;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16.5);
    doc.setTextColor(15, 23, 42);
    const rawTitle = toPdfSafeText(`${vehicle.model} ${vehicle.version}`.trim() || vehicle.brand);
    const titleLines = doc.splitTextToSize(rawTitle, innerW).slice(0, 2);
    doc.text(titleLines, innerX, cursorY);
    cursorY += titleLines.length * 6.5 + 2;

    const listingPrice = calculateListingPrice(vehicle);
    const priceLabel = toPdfSafeText(formatListingPrice(listingPrice));
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(21);
    doc.setTextColor(5, 150, 105); // emerald-600
    doc.text(priceLabel, innerX, cursorY);
    const priceWidth = doc.getTextWidth(priceLabel);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(5, 122, 85);
    if (priceWidth + 68 < innerW) {
      doc.text('Financiamos · Entrada no cartão em até 12x', innerX + priceWidth + 5, cursorY - 1);
    }
    cursorY += 7.2;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);
    const specsLine = toPdfSafeText(
      [
        formatMileage(vehicle.mileage),
        vehicle.transmission,
        vehicle.fuel,
        vehicle.color,
        vehicle.city,
      ]
        .filter(Boolean)
        .join('  ·  ')
    );
    const specsLines = doc.splitTextToSize(specsLine, innerW).slice(0, 1);
    doc.text(specsLines, innerX, cursorY);
    cursorY += 4.8;

    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.35);
    doc.line(innerX, cursorY, innerX + innerW, cursorY);
    cursorY += 5;

    // VEHICLE EQUIPMENT & FULL PUBLIC DESCRIPTION
    const details = buildVehicleCatalogDetails(vehicle);
    const maxDescY = finBoxY - 3;

    if (details.equipmentTags.length > 0 && cursorY < maxDescY) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      const equipText = `Contém: ${details.equipmentTags.join('  ·  ')}`;
      const equipLines = doc.splitTextToSize(equipText, innerW).slice(0, 3);
      for (const line of equipLines) {
        if (cursorY > maxDescY) break;
        doc.text(line, innerX, cursorY);
        cursorY += 4.4;
      }
      cursorY += 1;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    for (const desc of details.extraDescriptions) {
      if (cursorY > maxDescY) break;
      const lines = doc.splitTextToSize(`- ${desc}`, innerW).slice(0, 2);
      for (const line of lines) {
        if (cursorY > maxDescY) break;
        doc.text(line, innerX, cursorY);
        cursorY += 4.3;
      }
    }

    // ALWAYS-EXPOSED FINANCING + CREDIT CARD 12x + DOCUMENTS READY BANNER
    doc.setFillColor(236, 253, 245); // emerald-50
    doc.setDrawColor(110, 231, 183); // emerald-300
    doc.setLineWidth(0.4);
    doc.roundedRect(innerX, finBoxY, innerW, finBoxH, 2.5, 2.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(6, 95, 70); // emerald-800
    doc.text(details.financingHeadline, innerX + innerW / 2, finBoxY + 6.2, {
      align: 'center',
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 118, 110); // teal-700
    doc.text(details.conditionsSubline, innerX + innerW / 2, finBoxY + 11.8, {
      align: 'center',
    });

    // CLICKABLE WHATSAPP CTA BUTTON
    doc.setFillColor(5, 150, 105); // emerald-600
    doc.roundedRect(btnX, btnY, btnW, btnH, 2.5, 2.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text(
      `FALAR NO WHATSAPP SOBRE ESTE VEÍCULO · ${waNumber}`,
      btnX + btnW / 2,
      btnY + 8.5,
      { align: 'center' }
    );

    const waHref = buildWhatsAppHref(
      profile.whatsappNumber,
      `Olá! Vi o catálogo em PDF e tenho interesse no ${vehicle.brand} ${vehicle.model} ${vehicle.year} (${formatListingPrice(listingPrice)}). Pode me enviar mais detalhes?`
    );
    doc.link(btnX, btnY, btnW, btnH, { url: waHref });
  }

  const pdfBlob = doc.output('blob');
  const dateSlug = new Date().toISOString().slice(0, 10);
  const file = new File([pdfBlob], `catalogo-veiculos-${dateSlug}.pdf`, {
    type: 'application/pdf',
  });

  return {
    file,
    pageCount: totalPages,
    vehicleCount: list.length,
  };
}
