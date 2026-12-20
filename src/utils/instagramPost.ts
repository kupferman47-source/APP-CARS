import JSZip from 'jszip';
import type { BrokerProfile, Vehicle } from '../types';
import {
  calculateListingPrice,
  copyTextSafely,
  formatListingPrice,
  formatMileage,
} from './formatters';

export interface InstagramPhotoItem {
  url: string;
  label: string;
  slotId?: string;
}

export type InstagramFormat = 'carousel_1080' | 'stories_1920';

const SQUARE_SIZE = 1080;
const STORY_WIDTH = 1080;
const STORY_HEIGHT = 1920;

const FONT_STACK =
  '"Plus Jakarta Sans", "Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const MONO_STACK =
  '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

export function getPublicVehiclePhotos(vehicle: Vehicle): InstagramPhotoItem[] {
  const seen = new Set<string>();
  const items: InstagramPhotoItem[] = [];

  if (vehicle.photos && vehicle.photos.length > 0) {
    for (const photo of vehicle.photos) {
      if (photo.dataUrl && !seen.has(photo.dataUrl)) {
        seen.add(photo.dataUrl);
        items.push({
          url: photo.dataUrl,
          label: photo.label || 'Foto do veículo',
          slotId: photo.slotId,
        });
      }
    }
  }

  if (items.length === 0 && typeof vehicle.imageUrl === 'string' && vehicle.imageUrl) {
    items.push({
      url: vehicle.imageUrl,
      label: vehicle.coverLabel || 'Foto principal',
      slotId: vehicle.coverSlotId,
    });
  }

  return items;
}

function slugifyFileName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Falha ao carregar imagem: ${src}`));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1).trimEnd();
  }
  return `${trimmed}…`;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];

  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = words.slice(i).join(' ');
        current = truncateToWidth(ctx, rest, maxWidth);
        break;
      }
    }
  }

  lines.push(truncateToWidth(ctx, current, maxWidth));
  return lines.slice(0, maxLines);
}

function drawContainedPhotoWithAmbientFill(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  stageX: number,
  stageY: number,
  stageW: number,
  stageH: number,
  padding = 0
): void {
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  if (!imgW || !imgH) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(stageX, stageY, stageW, stageH);
  ctx.clip();

  // 1) Blurred ambient cover backdrop so there are never harsh black bars
  const coverScale = Math.max(stageW / imgW, stageH / imgH) * 1.08;
  const coverW = imgW * coverScale;
  const coverH = imgH * coverScale;
  const coverX = stageX + (stageW - coverW) / 2;
  const coverY = stageY + (stageH - coverH) / 2;

  ctx.save();
  try {
    ctx.filter = 'blur(28px) brightness(0.42) saturate(1.15)';
  } catch {
    // Fallback if canvas filter is unavailable
  }
  ctx.drawImage(img, coverX, coverY, coverW, coverH);
  ctx.restore();

  // Soft dark veil over blurred backdrop for high contrast
  ctx.fillStyle = 'rgba(11, 17, 32, 0.36)';
  ctx.fillRect(stageX, stageY, stageW, stageH);

  // 2) Full uncut vehicle photo (object-contain)
  const availW = Math.max(100, stageW - padding * 2);
  const availH = Math.max(100, stageH - padding * 2);
  const containScale = Math.min(availW / imgW, availH / imgH);
  const drawW = imgW * containScale;
  const drawH = imgH * containScale;
  const drawX = stageX + (stageW - drawW) / 2;
  const drawY = stageY + (stageH - drawH) / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();

  ctx.restore();
}

function canvasToBlob(canvas: HTMLCanvasElement, quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Não foi possível gerar a imagem JPEG.'));
      },
      'image/jpeg',
      quality
    );
  });
}

// ============================================================================
// 1. CAROUSEL / FEED SQUARE 1080x1080
// ============================================================================

export async function renderInstagramCoverCanvas(
  vehicle: Vehicle,
  profile: BrokerProfile,
  coverPhotoUrl: string,
  options?: { isCarouselCover?: boolean; totalSlides?: number }
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = SQUARE_SIZE;
  canvas.height = SQUARE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  const listingPrice = calculateListingPrice(vehicle);
  const priceLabel = formatListingPrice(listingPrice);
  const isBelowFipe =
    listingPrice > 0 && vehicle.fipePrice > 0 && listingPrice < vehicle.fipePrice;

  // Base dark slate background
  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, SQUARE_SIZE, SQUARE_SIZE);

  // Top emerald accent bar
  ctx.fillStyle = '#10B981';
  ctx.fillRect(0, 0, SQUARE_SIZE, 8);

  // Header bar (y: 8..84)
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 8, SQUARE_SIZE, 76);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = `800 24px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const brandText = truncateToWidth(
    ctx,
    (profile.brandName || 'USADO FÁCIL Paraíso-TO e Vale do Araguaia').toUpperCase(),
    640
  );
  ctx.fillText(brandText, 44, 47);

  const cityLabel = vehicle.city || profile.city || 'Paraíso do Tocantins - TO';
  ctx.font = `600 19px ${FONT_STACK}`;
  ctx.fillStyle = '#CBD5E1';
  ctx.textAlign = 'right';
  const trimmedCity = truncateToWidth(ctx, cityLabel, 320);
  ctx.fillText(trimmedCity, SQUARE_SIZE - 44, 47);

  const cityWidth = ctx.measureText(trimmedCity).width;
  ctx.fillStyle = '#10B981';
  ctx.beginPath();
  ctx.arc(SQUARE_SIZE - 44 - cityWidth - 14, 47, 4.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fillRect(0, 84, SQUARE_SIZE, 1);

  // Photo stage (y: 85..725 => 640px tall)
  const stageY = 85;
  const stageH = 640;
  try {
    const img = await loadImage(coverPhotoUrl);
    drawContainedPhotoWithAmbientFill(ctx, img, 0, stageY, SQUARE_SIZE, stageH, 10);
  } catch {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, stageY, SQUARE_SIZE, stageH);
    ctx.fillStyle = '#94A3B8';
    ctx.font = `600 24px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('Foto indisponível', SQUARE_SIZE / 2, stageY + stageH / 2);
  }

  // Smooth fade at bottom of photo stage
  const fadeGrad = ctx.createLinearGradient(0, stageY + stageH - 72, 0, stageY + stageH);
  fadeGrad.addColorStop(0, 'rgba(11, 17, 32, 0)');
  fadeGrad.addColorStop(1, 'rgba(11, 17, 32, 1)');
  ctx.fillStyle = fadeGrad;
  ctx.fillRect(0, stageY + stageH - 72, SQUARE_SIZE, 72);

  if (isBelowFipe) {
    ctx.font = `800 18px ${FONT_STACK}`;
    const badgeText = 'ABAIXO DA FIPE';
    const badgeW = ctx.measureText(badgeText).width + 28;
    drawRoundedRect(ctx, 40, stageY + 22, badgeW, 38, 6);
    ctx.fillStyle = '#059669';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, 54, stageY + 42);
  }

  if (options?.isCarouselCover && (options.totalSlides ?? 1) > 1) {
    const hintText = `ARRASTE PARA VER ${options.totalSlides} FOTOS →`;
    ctx.font = `700 17px ${FONT_STACK}`;
    const hintW = ctx.measureText(hintText).width + 26;
    const hintX = SQUARE_SIZE - 40 - hintW;
    const hintY = stageY + stageH - 48;
    drawRoundedRect(ctx, hintX, hintY, hintW, 36, 6);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(hintText, hintX + 13, hintY + 19);
  }

  // Bottom editorial info block (y: 725..1080)
  const padX = 44;
  const contentW = SQUARE_SIZE - padX * 2;
  let cursorY = 740;

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 19px ${FONT_STACK}`;
  const eyebrow = `${vehicle.brand.toUpperCase()}  ·  ${vehicle.year}  ·  ${vehicle.bodyType.toUpperCase()}`;
  ctx.fillText(truncateToWidth(ctx, eyebrow, contentW), padX, cursorY);
  cursorY += 28;

  const rawTitle = `${vehicle.model} ${vehicle.version}`.trim();
  const titleFontSize = rawTitle.length > 32 ? 34 : 40;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${titleFontSize}px ${FONT_STACK}`;
  const titleLines = wrapTextLines(ctx, rawTitle, contentW, 2);
  const titleLineHeight = titleFontSize + 6;
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += titleLineHeight;
  }

  cursorY += 4;
  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 21px ${FONT_STACK}`;
  const specs = [
    formatMileage(vehicle.mileage),
    vehicle.transmission,
    vehicle.fuel,
    vehicle.color,
  ]
    .filter(Boolean)
    .join('  •  ');
  ctx.fillText(truncateToWidth(ctx, specs, contentW), padX, cursorY);

  // Horizontal rule above Price & WhatsApp CTA
  const dividerY = 918;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(padX, dividerY, contentW, 1.5);

  const priceTopY = dividerY + 20;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#94A3B8';
  ctx.font = `700 16px ${FONT_STACK}`;
  ctx.fillText(
    listingPrice > 0 ? 'VALOR À VISTA / FINANCIADO' : 'CONDIÇÃO DE VENDA',
    padX,
    priceTopY
  );

  ctx.fillStyle = '#34D399';
  ctx.font = `800 ${listingPrice > 0 ? 52 : 42}px ${MONO_STACK}`;
  ctx.fillText(priceLabel, padX, priceTopY + 24);

  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 17px ${FONT_STACK}`;
  ctx.fillText(
    vehicle.acceptsTradeIn
      ? 'Aceita troca · Financiamento em até 60x no CPF'
      : 'Financiamento bancário em até 60x no CPF',
    padX,
    priceTopY + 90
  );

  // Right: WhatsApp contact box
  const ctaW = 362;
  const ctaH = 112;
  const ctaX = SQUARE_SIZE - padX - ctaW;
  const ctaY = dividerY + 18;

  drawRoundedRect(ctx, ctaX, ctaY, ctaW, ctaH, 12);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 16px ${FONT_STACK}`;
  ctx.fillText('CHAME NO WHATSAPP', ctaX + ctaW / 2, ctaY + 16);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 30px ${MONO_STACK}`;
  ctx.fillText(
    profile.whatsappNumber || '(66) 99680-9480',
    ctaX + ctaW / 2,
    ctaY + 42
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 15px ${FONT_STACK}`;
  ctx.fillText('Simulação rápida pelo CPF', ctaX + ctaW / 2, ctaY + 80);

  return canvas;
}

export async function renderInstagramDetailSlideCanvas(
  vehicle: Vehicle,
  profile: BrokerProfile,
  photoItem: InstagramPhotoItem,
  slideIndex: number,
  totalSlides: number
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = SQUARE_SIZE;
  canvas.height = SQUARE_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  const listingPrice = calculateListingPrice(vehicle);
  const priceLabel = formatListingPrice(listingPrice);

  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, SQUARE_SIZE, SQUARE_SIZE);

  // Top emerald accent bar
  ctx.fillStyle = '#10B981';
  ctx.fillRect(0, 0, SQUARE_SIZE, 8);

  // Slim top bar (y: 8..84)
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 8, SQUARE_SIZE, 76);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `800 24px ${FONT_STACK}`;
  const titleText = truncateToWidth(
    ctx,
    `${vehicle.brand} ${vehicle.model} ${vehicle.year}`,
    640
  );
  ctx.fillText(titleText, 44, 46);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 26px ${MONO_STACK}`;
  ctx.fillText(priceLabel, SQUARE_SIZE - 44, 46);

  // Large uncut photo stage (y: 84..962 => 878px tall)
  const stageY = 84;
  const stageH = 878;
  try {
    const img = await loadImage(photoItem.url);
    drawContainedPhotoWithAmbientFill(ctx, img, 0, stageY, SQUARE_SIZE, stageH, 12);
  } catch {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, stageY, SQUARE_SIZE, stageH);
  }

  // Bottom bar (y: 962..1080)
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 962, SQUARE_SIZE, SQUARE_SIZE - 962);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fillRect(0, 962, SQUARE_SIZE, 1);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 22px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(ctx, profile.brandName || 'USADO FÁCIL Paraíso-TO e Vale do Araguaia', 540),
    44,
    986
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 18px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(ctx, `${photoItem.label}  ·  Foto ${slideIndex + 1} de ${totalSlides}`, 540),
    44,
    1020
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 24px ${MONO_STACK}`;
  ctx.fillText(
    `WhatsApp ${profile.whatsappNumber || '(66) 99680-9480'}`,
    SQUARE_SIZE - 44,
    988
  );

  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 18px ${FONT_STACK}`;
  ctx.fillText('Financiamento em até 60x no CPF', SQUARE_SIZE - 44, 1022);

  return canvas;
}

// ============================================================================
// 2. STORIES VERTICAL 1080x1920
// ============================================================================

export async function renderInstagramStoryCoverCanvas(
  vehicle: Vehicle,
  profile: BrokerProfile,
  coverPhotoUrl: string,
  options?: { slideNumber?: number; totalSlides?: number }
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = STORY_WIDTH;
  canvas.height = STORY_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  const listingPrice = calculateListingPrice(vehicle);
  const priceLabel = formatListingPrice(listingPrice);
  const isBelowFipe =
    listingPrice > 0 && vehicle.fipePrice > 0 && listingPrice < vehicle.fipePrice;
  const padX = 56;
  const contentW = STORY_WIDTH - padX * 2;

  // Full vertical dark slate canvas
  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);

  // Subtle top accent strip
  ctx.fillStyle = '#10B981';
  ctx.fillRect(0, 0, STORY_WIDTH, 10);

  // Safe top zone header (starts at y=160 to clear Instagram Stories username/progress bar)
  const headerY = 152;
  drawRoundedRect(ctx, padX, headerY, contentW, 74, 14);
  ctx.fillStyle = '#111C33';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `800 24px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(
      ctx,
      (profile.brandName || 'USADO FÁCIL Paraíso-TO e Vale do Araguaia').toUpperCase(),
      600
    ),
    padX + 24,
    headerY + 38
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#34D399';
  ctx.font = `700 20px ${FONT_STACK}`;
  const rightTopLabel =
    options?.totalSlides && options.totalSlides > 1
      ? `${options.slideNumber ?? 1}/${options.totalSlides} · ${vehicle.city || profile.city}`
      : vehicle.city || profile.city || 'Paraíso-TO';
  ctx.fillText(truncateToWidth(ctx, rightTopLabel, 320), STORY_WIDTH - padX - 24, headerY + 38);

  // Title & Specs Header Block (y: 254..450)
  let cursorY = 256;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 23px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(
      ctx,
      `${vehicle.brand.toUpperCase()}  ·  ${vehicle.year}  ·  ${vehicle.bodyType.toUpperCase()}`,
      contentW
    ),
    padX,
    cursorY
  );
  cursorY += 36;

  const rawTitle = `${vehicle.model} ${vehicle.version}`.trim();
  const titleFontSize = rawTitle.length > 28 ? 44 : 52;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${titleFontSize}px ${FONT_STACK}`;
  const titleLines = wrapTextLines(ctx, rawTitle, contentW, 2);
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += titleFontSize + 8;
  }

  cursorY += 6;
  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 23px ${FONT_STACK}`;
  const specs = [
    formatMileage(vehicle.mileage),
    vehicle.transmission,
    vehicle.fuel,
    vehicle.color,
  ]
    .filter(Boolean)
    .join('  •  ');
  ctx.fillText(truncateToWidth(ctx, specs, contentW), padX, cursorY);

  // Giant Uncut Photo Stage (y: 472..1312 => 840px tall)
  const stageY = 472;
  const stageH = 840;
  try {
    const img = await loadImage(coverPhotoUrl);
    drawContainedPhotoWithAmbientFill(ctx, img, 0, stageY, STORY_WIDTH, stageH, 12);
  } catch {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, stageY, STORY_WIDTH, stageH);
    ctx.fillStyle = '#94A3B8';
    ctx.font = `600 26px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('Foto indisponível', STORY_WIDTH / 2, stageY + stageH / 2);
  }

  if (isBelowFipe) {
    ctx.font = `800 20px ${FONT_STACK}`;
    const badgeText = 'ABAIXO DA TABELA FIPE';
    const badgeW = ctx.measureText(badgeText).width + 32;
    drawRoundedRect(ctx, padX, stageY + 26, badgeW, 44, 8);
    ctx.fillStyle = '#059669';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, padX + 16, stageY + 49);
  }

  // Offer & CTA Card (y: 1344..1692 => cleanly above Instagram bottom ~225px UI overlay)
  const cardX = padX;
  const cardY = 1344;
  const cardW = contentW;
  const cardH = 344;

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 20);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.55)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#94A3B8';
  ctx.font = `700 19px ${FONT_STACK}`;
  ctx.fillText(
    listingPrice > 0 ? 'VALOR À VISTA / FINANCIADO' : 'CONDIÇÃO DE VENDA',
    cardX + 34,
    cardY + 28
  );

  ctx.fillStyle = '#34D399';
  ctx.font = `800 ${listingPrice > 0 ? 64 : 50}px ${MONO_STACK}`;
  ctx.fillText(priceLabel, cardX + 34, cardY + 58);

  ctx.fillStyle = '#E2E8F0';
  ctx.font = `600 21px ${FONT_STACK}`;
  ctx.fillText(
    vehicle.acceptsTradeIn
      ? 'Financiamos em até 60x · Passamos cartão · Aceita troca'
      : 'Financiamos em até 60x no CPF · Passamos cartão de crédito',
    cardX + 34,
    cardY + 138
  );

  // Inner WhatsApp CTA strip inside card
  const waBoxX = cardX + 28;
  const waBoxY = cardY + 190;
  const waBoxW = cardW - 56;
  const waBoxH = 122;

  drawRoundedRect(ctx, waBoxX, waBoxY, waBoxW, waBoxH, 14);
  ctx.fillStyle = '#064E3B';
  ctx.fill();
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#6EE7B7';
  ctx.font = `800 19px ${FONT_STACK}`;
  ctx.fillText('CHAME NO WHATSAPP PARA SIMULAÇÃO', STORY_WIDTH / 2, waBoxY + 18);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 38px ${MONO_STACK}`;
  ctx.fillText(
    profile.whatsappNumber || '(66) 99680-9480',
    STORY_WIDTH / 2,
    waBoxY + 46
  );

  ctx.fillStyle = '#D1FAE5';
  ctx.font = `600 18px ${FONT_STACK}`;
  ctx.fillText('Responda "QUERO" para receber o link de simulação', STORY_WIDTH / 2, waBoxY + 90);

  // Quiet brand marker in safe lower margin
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#64748B';
  ctx.font = `600 19px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(
      ctx,
      `${profile.brandName || 'USADO FÁCIL Paraíso-TO e Vale do Araguaia'} · ${profile.city || 'Paraíso-TO'}`,
      contentW
    ),
    STORY_WIDTH / 2,
    1730
  );

  return canvas;
}

export async function renderInstagramStoryDetailSlideCanvas(
  vehicle: Vehicle,
  profile: BrokerProfile,
  photoItem: InstagramPhotoItem,
  slideIndex: number,
  totalSlides: number
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = STORY_WIDTH;
  canvas.height = STORY_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  const listingPrice = calculateListingPrice(vehicle);
  const priceLabel = formatListingPrice(listingPrice);
  const padX = 56;
  const contentW = STORY_WIDTH - padX * 2;

  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);

  ctx.fillStyle = '#10B981';
  ctx.fillRect(0, 0, STORY_WIDTH, 10);

  // Top safe header (y: 152..244)
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 152, STORY_WIDTH, 92);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 28px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(ctx, `${vehicle.brand} ${vehicle.model} ${vehicle.year}`, 620),
    padX,
    198
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 30px ${MONO_STACK}`;
  ctx.fillText(priceLabel, STORY_WIDTH - padX, 198);

  // Huge Uncut Photo Stage (y: 268..1488 => 1220px tall)
  const stageY = 268;
  const stageH = 1220;
  try {
    const img = await loadImage(photoItem.url);
    drawContainedPhotoWithAmbientFill(ctx, img, 0, stageY, STORY_WIDTH, stageH, 14);
  } catch {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, stageY, STORY_WIDTH, stageH);
  }

  // Bottom Story Card (y: 1516..1688)
  drawRoundedRect(ctx, padX, 1516, contentW, 172, 18);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 24px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(ctx, `${photoItem.label}  ·  Foto ${slideIndex + 1} de ${totalSlides}`, 520),
    padX + 28,
    1546
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 20px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(ctx, profile.brandName || 'USADO FÁCIL Paraíso-TO e Vale do Araguaia', 520),
    padX + 28,
    1584
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 26px ${MONO_STACK}`;
  ctx.fillText(
    profile.whatsappNumber || '(66) 99680-9480',
    STORY_WIDTH - padX - 28,
    1546
  );

  ctx.fillStyle = '#CBD5E1';
  ctx.font = `600 19px ${FONT_STACK}`;
  ctx.fillText('Simulação rápida · Até 60x', STORY_WIDTH - padX - 28, 1584);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#D1FAE5';
  ctx.font = `600 19px ${FONT_STACK}`;
  ctx.fillText('Responda "QUERO" ou chame no WhatsApp para simular', STORY_WIDTH / 2, 1636);

  return canvas;
}

// ============================================================================
// BUILDER & SHARE HELPERS
// ============================================================================

export async function buildInstagramPostFiles(params: {
  vehicle: Vehicle;
  profile: BrokerProfile;
  coverPhotoUrl: string;
  format?: InstagramFormat;
  mode: 'single' | 'carousel';
  maxCarouselSlides?: number;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ files: File[]; coverDataUrl: string }> {
  const {
    vehicle,
    profile,
    coverPhotoUrl,
    format = 'carousel_1080',
    mode,
    maxCarouselSlides = 10,
    onProgress,
  } = params;
  const slug = slugifyFileName(`${vehicle.brand}-${vehicle.model}-${vehicle.year}`) || 'veiculo';
  const dimTag = format === 'stories_1920' ? 'stories-1080x1920' : 'carrossel-1080x1080';

  const allPhotos = getPublicVehiclePhotos(vehicle);
  const orderedPhotos: InstagramPhotoItem[] = [];

  const selectedMatch = allPhotos.find((p) => p.url === coverPhotoUrl);
  orderedPhotos.push(selectedMatch ?? { url: coverPhotoUrl, label: 'Foto principal' });

  if (mode === 'carousel') {
    for (const item of allPhotos) {
      if (orderedPhotos.length >= maxCarouselSlides) break;
      if (item.url !== coverPhotoUrl) {
        orderedPhotos.push(item);
      }
    }
  }

  const totalSlides = orderedPhotos.length;
  onProgress?.(0, totalSlides);

  const coverCanvas =
    format === 'stories_1920'
      ? await renderInstagramStoryCoverCanvas(vehicle, profile, orderedPhotos[0].url, {
          slideNumber: 1,
          totalSlides,
        })
      : await renderInstagramCoverCanvas(vehicle, profile, orderedPhotos[0].url, {
          isCarouselCover: mode === 'carousel' && totalSlides > 1,
          totalSlides,
        });

  const coverDataUrl = coverCanvas.toDataURL('image/jpeg', 0.9);
  const coverBlob = await canvasToBlob(coverCanvas, 0.92);

  const files: File[] = [
    new File([coverBlob], `instagram-${slug}-${dimTag}-01-capa.jpg`, {
      type: 'image/jpeg',
    }),
  ];
  onProgress?.(1, totalSlides);

  if (mode === 'carousel' && totalSlides > 1) {
    for (let i = 1; i < totalSlides; i++) {
      const slideCanvas =
        format === 'stories_1920'
          ? await renderInstagramStoryDetailSlideCanvas(
              vehicle,
              profile,
              orderedPhotos[i],
              i,
              totalSlides
            )
          : await renderInstagramDetailSlideCanvas(
              vehicle,
              profile,
              orderedPhotos[i],
              i,
              totalSlides
            );
      const slideBlob = await canvasToBlob(slideCanvas, 0.9);
      const num = String(i + 1).padStart(2, '0');
      files.push(
        new File([slideBlob], `instagram-${slug}-${dimTag}-${num}.jpg`, {
          type: 'image/jpeg',
        })
      );
      onProgress?.(i + 1, totalSlides);
    }
  }

  return { files, coverDataUrl };
}

export function pickLateralVehiclePhoto(vehicle: Vehicle): InstagramPhotoItem | null {
  const photos = getPublicVehiclePhotos(vehicle);
  if (photos.length === 0) return null;
  if (photos.length === 1) return photos[0];

  const getMeta = (p: InstagramPhotoItem) => `${p.slotId || ''} ${p.label || ''}`.toLowerCase();

  const isInteriorOrDetail = (meta: string) =>
    /painel|banco|volante|veloc[ií]metro|od[oô]metro|hod[oô]metro|\bkm\b|motor|porta-malas|interior|console|multim[ií]dia|roda|pneu|chassi|etiqueta|chave/i.test(
      meta
    );

  const isStraightFront = (meta: string) =>
    /frente-reta|frente\s+reta|moto-frente|dianteira-reta|\bfrontal\b|\bfarol\b|\bfrente\b/i.test(
      meta
    );

  const isStraightRear = (meta: string) =>
    /traseira-reta|traseira\s+reta|rabeta/i.test(meta);

  // 1. Explicit lateral / side / profile angle (cars & motos)
  const explicitLateral = photos.find((p) => {
    const meta = getMeta(p);
    return (
      /(lateral|lado|perfil|\bside\b)/i.test(meta) &&
      !isInteriorOrDetail(meta) &&
      !isStraightFront(meta)
    );
  });
  if (explicitLateral) return explicitLateral;

  // 2. Side-showing 3/4 angles (prefer non-front / secondary 3/4 angles first so we avoid front-only shots)
  const sideThreeQuarter =
    photos.find((p, idx) => {
      const meta = getMeta(p);
      return (
        idx > 0 &&
        /(3\/4|traseira-direita|traseira-esquerda|dianteira-direita|dianteira-esquerda)/i.test(meta) &&
        !isInteriorOrDetail(meta) &&
        !isStraightFront(meta) &&
        !isStraightRear(meta)
      );
    }) ||
    photos.find((p) => {
      const meta = getMeta(p);
      return (
        /(traseira-direita|traseira-esquerda|dianteira-direita|3\/4)/i.test(meta) &&
        !isInteriorOrDetail(meta) &&
        !isStraightFront(meta) &&
        !isStraightRear(meta)
      );
    });
  if (sideThreeQuarter) return sideThreeQuarter;

  // 3. Multi-photo imports with generic labels ("Foto 2", "Foto 3", etc.):
  //    Photo 0 is typically the front cover — pick the first non-front, non-interior exterior angle (usually Foto 2 = side profile)
  const secondarySideCandidate = photos.find((p, idx) => {
    if (idx === 0) return false;
    const meta = getMeta(p);
    return !isInteriorOrDetail(meta) && !isStraightFront(meta) && !isStraightRear(meta);
  });
  if (secondarySideCandidate) return secondarySideCandidate;

  // 4. Any non-front, non-interior exterior photo
  const anyNonFront = photos.find((p) => {
    const meta = getMeta(p);
    return !isInteriorOrDetail(meta) && !isStraightFront(meta);
  });
  return anyNonFront || photos[1] || photos[0];
}

export async function renderStatusLateralCardCanvas(
  vehicle: Vehicle,
  profile: BrokerProfile,
  photoUrl: string
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = STORY_WIDTH;
  canvas.height = STORY_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  const listingPrice = calculateListingPrice(vehicle);
  const priceLabel = formatListingPrice(listingPrice);
  const padX = 56;
  const contentW = STORY_WIDTH - padX * 2;

  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, STORY_WIDTH, STORY_HEIGHT);

  ctx.fillStyle = '#10B981';
  ctx.fillRect(0, 0, STORY_WIDTH, 10);

  // Safe top zone header (y: 148..214)
  const headerY = 148;
  drawRoundedRect(ctx, padX, headerY, contentW, 66, 14);
  ctx.fillStyle = '#111C33';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `800 22px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(ctx, (profile.brandName || 'USADO FÁCIL Paraíso-TO e Vale do Araguaia').toUpperCase(), 620),
    padX + 22,
    headerY + 34
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#34D399';
  ctx.font = `700 20px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(ctx, vehicle.city || profile.city || 'Paraíso-TO', 290),
    STORY_WIDTH - padX - 22,
    headerY + 34
  );

  // Car Name, Model & Year Block (y: 244..446)
  let cursorY = 246;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 26px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(ctx, `${vehicle.brand.toUpperCase()}  ·  ANO ${vehicle.year}`, contentW),
    padX,
    cursorY
  );
  cursorY += 38;

  const modelTitle = [vehicle.model, vehicle.version]
    .filter((part) => typeof part === 'string' && part.trim().length > 0)
    .join(' ')
    .trim();
  const titleFontSize = modelTitle.length > 26 ? 46 : 54;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${titleFontSize}px ${FONT_STACK}`;
  const titleLines = wrapTextLines(ctx, modelTitle || vehicle.brand, contentW, 2);
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += titleFontSize + 8;
  }

  cursorY += 6;
  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 22px ${FONT_STACK}`;
  const specs = [formatMileage(vehicle.mileage), vehicle.transmission, vehicle.fuel, vehicle.color]
    .filter(Boolean)
    .join('  •  ');
  ctx.fillText(truncateToWidth(ctx, specs, contentW), padX, cursorY);

  // Giant Uncut Lateral Photo Stage (y: 462..1332 => 870px tall)
  const stageY = 462;
  const stageH = 870;
  try {
    const img = await loadImage(photoUrl);
    drawContainedPhotoWithAmbientFill(ctx, img, 0, stageY, STORY_WIDTH, stageH, 12);
  } catch {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, stageY, STORY_WIDTH, stageH);
    ctx.fillStyle = '#94A3B8';
    ctx.font = `600 26px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('Foto indisponível', STORY_WIDTH / 2, stageY + stageH / 2);
  }

  // Price & Broker WhatsApp Number Card (y: 1364..1698 => safe above bottom reply bar)
  const cardX = padX;
  const cardY = 1364;
  const cardW = contentW;
  const cardH = 334;

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 22);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = 'rgba(16, 185, 129, 0.65)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#94A3B8';
  ctx.font = `700 20px ${FONT_STACK}`;
  ctx.fillText(
    listingPrice > 0 ? 'VALOR DO VEÍCULO' : 'CONDIÇÃO DE VENDA',
    STORY_WIDTH / 2,
    cardY + 26
  );

  ctx.fillStyle = '#34D399';
  ctx.font = `800 ${listingPrice > 0 ? 72 : 52}px ${MONO_STACK}`;
  ctx.fillText(priceLabel, STORY_WIDTH / 2, cardY + 56);

  // Broker Phone Strip
  const waBoxX = cardX + 28;
  const waBoxY = cardY + 158;
  const waBoxW = cardW - 56;
  const waBoxH = 146;

  drawRoundedRect(ctx, waBoxX, waBoxY, waBoxW, waBoxH, 16);
  ctx.fillStyle = '#064E3B';
  ctx.fill();
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#A7F3D0';
  ctx.font = `800 20px ${FONT_STACK}`;
  ctx.fillText('FALE COMIGO NO WHATSAPP', STORY_WIDTH / 2, waBoxY + 22);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 48px ${MONO_STACK}`;
  ctx.fillText(
    profile.whatsappNumber || '(66) 99680-9480',
    STORY_WIDTH / 2,
    waBoxY + 54
  );

  ctx.fillStyle = '#D1FAE5';
  ctx.font = `600 18px ${FONT_STACK}`;
  ctx.fillText('Financiamento em até 60x · Cartão até 12x', STORY_WIDTH / 2, waBoxY + 112);

  return canvas;
}

export async function buildStatusLateralImageFile(params: {
  vehicle: Vehicle;
  profile: BrokerProfile;
  photoUrl?: string;
}): Promise<{ file: File; dataUrl: string; usedPhotoUrl: string }> {
  const { vehicle, profile, photoUrl } = params;
  const fallbackLateral = pickLateralVehiclePhoto(vehicle);
  const usedPhotoUrl = photoUrl || fallbackLateral?.url || vehicle.imageUrl;
  const slug = slugifyFileName(`${vehicle.brand}-${vehicle.model}-${vehicle.year}`) || 'veiculo';

  const canvas = await renderStatusLateralCardCanvas(vehicle, profile, usedPhotoUrl);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  const blob = await canvasToBlob(canvas, 0.92);
  const file = new File([blob], `status-${slug}-lateral-1080x1920.jpg`, {
    type: 'image/jpeg',
  });
  return { file, dataUrl, usedPhotoUrl };
}

export async function buildBatchWhatsAppStatusFiles(params: {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  onEnsureVehiclePhotos?: (vehicleId: string) => void | Promise<unknown>;
  onProgress?: (done: number, total: number, currentTitle: string) => void;
}): Promise<{ files: File[]; vehicleIds: string[]; count: number }> {
  const { vehicles, profile, onEnsureVehiclePhotos, onProgress } = params;
  const files: File[] = [];
  const vehicleIds: string[] = [];
  const total = vehicles.length;

  for (let i = 0; i < total; i++) {
    let v = vehicles[i];
    const title = `${v.brand} ${v.model} ${v.year}`.trim();
    onProgress?.(i, total, title);

    // Hydrate cloud gallery so we can pick the true side/lateral photo (not just the front cover)
    if (
      onEnsureVehiclePhotos &&
      !v.cloudGalleryLoaded &&
      (v.hasCloudGallery || (v.photos?.length ?? 0) <= 1)
    ) {
      try {
        const hydrated = await onEnsureVehiclePhotos(v.id);
        if (hydrated && typeof hydrated === 'object' && 'id' in hydrated) {
          v = hydrated as Vehicle;
        }
      } catch {
        // Proceed with available photos if cloud hydration fails
      }
    }

    const sidePhoto = pickLateralVehiclePhoto(v);
    const chosenUrl = sidePhoto?.url || v.imageUrl;
    if (!chosenUrl) continue;

    try {
      const built = await buildStatusLateralImageFile({
        vehicle: v,
        profile,
        photoUrl: chosenUrl,
      });
      const num = String(files.length + 1).padStart(3, '0');
      const slug = slugifyFileName(`${v.brand}-${v.model}-${v.year}`) || `veiculo-${num}`;
      const fileName = `${num}-${slug}-status-lateral.jpg`;
      const numberedFile = new File([built.file], fileName, { type: 'image/jpeg' });
      files.push(numberedFile);
      vehicleIds.push(v.id);
    } catch {
      // Skip unreadable image without aborting the batch
    }

    // Yield briefly to keep mobile UI responsive during large batches
    if (i > 0 && i % 3 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  onProgress?.(total, total, 'Pronto!');
  return { files, vehicleIds, count: files.length };
}

export async function buildBatchWhatsAppStatusZip(params: {
  vehicles: Vehicle[];
  profile: BrokerProfile;
  onEnsureVehiclePhotos?: (vehicleId: string) => void | Promise<unknown>;
  onProgress?: (done: number, total: number, currentTitle: string) => void;
}): Promise<{ zipBlob: Blob; zipFileName: string; files: File[]; count: number }> {
  const { onProgress } = params;
  const { files } = await buildBatchWhatsAppStatusFiles(params);
  const zip = new JSZip();
  for (const file of files) {
    zip.file(file.name, file);
  }
  onProgress?.(params.vehicles.length, params.vehicles.length, 'Compactando arquivos...');
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const zipFileName = `status-whatsapp-lateral-${files.length}-veiculos.zip`;
  return { zipBlob, zipFileName, files, count: files.length };
}

export interface PickerFileWritable {
  write: (data: Blob | BufferSource | string) => Promise<void>;
  close: () => Promise<void>;
}

export interface PickerFileHandle {
  createWritable: () => Promise<PickerFileWritable>;
}

export interface PickerDirectoryHandle {
  name?: string;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<PickerDirectoryHandle>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<PickerFileHandle>;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<string>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<string>;
}

let cachedDesktopParentDir: PickerDirectoryHandle | null = null;

function sanitizeFolderSegment(value: string): string {
  return value
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim();
}

export async function buildCleanMarketplacePhotoFiles(params: {
  vehicle: Vehicle;
  maxPhotos?: number;
}): Promise<File[]> {
  const { vehicle, maxPhotos = 10 } = params;
  const photos = getPublicVehiclePhotos(vehicle).slice(0, maxPhotos);
  const slug = slugifyFileName(`${vehicle.brand}-${vehicle.model}-${vehicle.year}`) || 'veiculo';
  const files: File[] = [];

  for (let i = 0; i < photos.length; i++) {
    const num = String(i + 1).padStart(2, '0');
    try {
      const img = await loadImage(photos[i].url);
      const srcW = img.naturalWidth || img.width || 1200;
      const srcH = img.naturalHeight || img.height || 900;
      const scale = Math.min(1, 1600 / Math.max(srcW, srcH));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(srcW * scale));
      canvas.height = Math.max(1, Math.round(srcH * scale));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const blob = await canvasToBlob(canvas, 0.92);
        files.push(
          new File([blob], `marketplace-${slug}-${num}.jpg`, { type: 'image/jpeg' })
        );
        continue;
      }
    } catch {
      // Fallback: try fetching raw image blob if canvas draw is tainted
    }

    try {
      const response = await fetch(photos[i].url);
      if (response.ok) {
        const blob = await response.blob();
        const ext = blob.type.includes('png') ? 'png' : 'jpg';
        files.push(
          new File([blob], `marketplace-${slug}-${num}.${ext}`, {
            type: blob.type || 'image/jpeg',
          })
        );
      }
    } catch {
      // Skip unreadable external photo
    }
  }

  return files;
}

export function buildVehicleFolderName(
  vehicle: Vehicle,
  format?: InstagramFormat | 'marketplace'
): string {
  const listingPrice = calculateListingPrice(vehicle);
  const priceLabel = listingPrice > 0 ? formatListingPrice(listingPrice) : 'A combinar';
  const carTitle = [vehicle.brand, vehicle.model, vehicle.version]
    .filter((part) => typeof part === 'string' && part.trim().length > 0)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
  const dimSuffix =
    format === 'stories_1920'
      ? ' (1080x1920)'
      : format === 'carousel_1080'
        ? ' (1080x1080)'
        : format === 'marketplace'
          ? ' (Marketplace)'
          : '';
  const baseName = `${carTitle || 'Veiculo'} ${vehicle.year || ''} - ${priceLabel}${dimSuffix}`;
  const cleaned = sanitizeFolderSegment(baseName) || 'Veiculo';
  return cleaned.length > 110 ? cleaned.slice(0, 110).trim() : cleaned;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function triggerFilesDownload(files: File[]): void {
  const downloadOne = (file: File) => {
    triggerBlobDownload(file, file.name);
  };

  files.forEach((file, index) => {
    if (index === 0) {
      downloadOne(file);
    } else {
      setTimeout(() => downloadOne(file), index * 320);
    }
  });
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1)
  );
}

export function isMobileShareDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return true;
  return isIOSDevice();
}

export async function tryPickDesktopDirectory(): Promise<{
  cancelled: boolean;
  handle: PickerDirectoryHandle | null;
}> {
  if (typeof window === 'undefined' || isMobileShareDevice()) {
    return { cancelled: false, handle: null };
  }

  let isTopWindow = false;
  try {
    isTopWindow = window.self === window.top;
  } catch {
    isTopWindow = false;
  }

  const picker = (
    window as unknown as {
      showDirectoryPicker?: (options?: {
        id?: string;
        mode?: 'read' | 'readwrite';
        startIn?: 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos';
      }) => Promise<PickerDirectoryHandle>;
    }
  ).showDirectoryPicker;

  if (!isTopWindow || typeof picker !== 'function') {
    return { cancelled: false, handle: null };
  }

  if (cachedDesktopParentDir) {
    try {
      const state = await cachedDesktopParentDir.queryPermission?.({ mode: 'readwrite' });
      if (state === 'granted') {
        return { cancelled: false, handle: cachedDesktopParentDir };
      }
      const requested = await cachedDesktopParentDir.requestPermission?.({ mode: 'readwrite' });
      if (requested === 'granted') {
        return { cancelled: false, handle: cachedDesktopParentDir };
      }
    } catch {
      cachedDesktopParentDir = null;
    }
  }

  try {
    const handle = await picker({
      id: 'rotaprime-veiculos',
      mode: 'readwrite',
      startIn: 'downloads',
    });
    cachedDesktopParentDir = handle;
    return { cancelled: false, handle };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { cancelled: true, handle: null };
    }
    return { cancelled: false, handle: null };
  }
}

export async function saveInstagramFilesToVehicleFolder(params: {
  files: File[];
  vehicle: Vehicle;
  format?: InstagramFormat | 'marketplace';
  caption?: string;
  captionFileName?: string;
  directoryHandle?: PickerDirectoryHandle | null;
}): Promise<{
  mode: 'directory' | 'zip' | 'files';
  folderName: string;
  fileCount: number;
}> {
  const {
    files,
    vehicle,
    format,
    caption,
    captionFileName = 'legenda-instagram.txt',
    directoryHandle,
  } = params;
  const folderName = buildVehicleFolderName(vehicle, format);

  if (directoryHandle) {
    try {
      const subDir = await directoryHandle.getDirectoryHandle(folderName, { create: true });
      for (const file of files) {
        const fileHandle = await subDir.getFileHandle(file.name, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(file);
        await writable.close();
      }
      if (caption && caption.trim().length > 0) {
        const captionHandle = await subDir.getFileHandle(captionFileName, { create: true });
        const writable = await captionHandle.createWritable();
        await writable.write(caption);
        await writable.close();
      }
      return { mode: 'directory', folderName, fileCount: files.length };
    } catch {
      cachedDesktopParentDir = null;
    }
  }

  if (!isMobileShareDevice()) {
    const zip = new JSZip();
    const folder = zip.folder(folderName);
    if (folder) {
      for (const file of files) {
        folder.file(file.name, file);
      }
      if (caption && caption.trim().length > 0) {
        folder.file(captionFileName, caption);
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload(zipBlob, `${folderName}.zip`);
      return { mode: 'zip', folderName, fileCount: files.length };
    }
  }

  triggerFilesDownload(files);
  return { mode: 'files', folderName, fileCount: files.length };
}

export function canUseNativeFileShare(files: File[]): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

function getErrorName(err: unknown): string {
  if (err && typeof err === 'object' && 'name' in err) {
    return String((err as { name?: unknown }).name || '');
  }
  return '';
}

/**
 * Invokes Web Share API with ONLY `{ files: [file] }` and NO async work before
 * `navigator.share()` so iOS Safari and Android Chrome keep the user gesture alive
 * and display WhatsApp (Status / Chat) in the native share sheet.
 */
export async function shareFilesNatively(
  files: File[]
): Promise<'shared' | 'cancelled' | 'needs_tap' | 'unsupported'> {
  if (files.length === 0 || !canUseNativeFileShare(files)) {
    return 'unsupported';
  }
  try {
    await navigator.share({ files });
    return 'shared';
  } catch (err) {
    const name = getErrorName(err);
    if (name === 'AbortError') return 'cancelled';
    if (name === 'NotAllowedError' || name === 'InvalidStateError') return 'needs_tap';
    return 'unsupported';
  }
}

export async function shareStatusImageNatively(
  file: File
): Promise<'shared' | 'cancelled' | 'needs_tap' | 'unsupported'> {
  return shareFilesNatively([file]);
}

export async function shareOrDownloadInstagramFiles(params: {
  files: File[];
  caption: string;
  title: string;
}): Promise<{
  mode: 'shared' | 'downloaded' | 'cancelled' | 'needs_tap';
  copiedCaption: boolean;
}> {
  const { files, caption, title } = params;

  if (canUseNativeFileShare(files)) {
    try {
      // On iOS/mobile, passing `{ files }` without `text` prevents iOS from hiding WhatsApp/Instagram
      const shareData: ShareData = isIOSDevice()
        ? { files }
        : { files, title };
      await navigator.share(shareData);
      const copiedCaption = await copyTextSafely(caption);
      return { mode: 'shared', copiedCaption };
    } catch (err) {
      const name = getErrorName(err);
      if (name === 'AbortError') {
        const copiedCaption = await copyTextSafely(caption);
        return { mode: 'cancelled', copiedCaption };
      }
      if (name === 'NotAllowedError' || name === 'InvalidStateError') {
        const copiedCaption = await copyTextSafely(caption);
        return { mode: 'needs_tap', copiedCaption };
      }
    }
  }

  const copiedCaption = await copyTextSafely(caption);
  triggerFilesDownload(files);
  return { mode: 'downloaded', copiedCaption };
}

export interface InstagramApiStatus {
  configured: boolean;
  username?: string;
  name?: string;
  tokenWarning?: string;
  missingEnvVars: string[];
}

export async function fetchInstagramApiStatus(): Promise<InstagramApiStatus> {
  try {
    const res = await fetch('/api/instagram/status');
    if (!res.ok) {
      return { configured: false, missingEnvVars: [] };
    }
    return (await res.json()) as InstagramApiStatus;
  } catch {
    return { configured: false, missingEnvVars: [] };
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Falha ao ler arquivo JPEG.'));
    };
    reader.onerror = () => reject(new Error('Falha ao converter imagem para envio.'));
    reader.readAsDataURL(file);
  });
}

export async function publishInstagramCarouselViaApi(params: {
  files: File[];
  caption: string;
  brokerSessionToken: string;
  postType?: 'feed' | 'story';
}): Promise<{ mediaId: string; permalink: string | null; publishedCount: number }> {
  const { files, caption, brokerSessionToken, postType = 'feed' } = params;
  const images = await Promise.all(files.map((f) => fileToDataUrl(f)));

  const res = await fetch('/api/instagram/publish', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${brokerSessionToken}`,
    },
    body: JSON.stringify({
      images,
      caption,
      postType,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    mediaId?: string;
    permalink?: string | null;
    publishedCount?: number;
    error?: string;
  };

  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Não foi possível publicar automaticamente no Instagram.');
  }

  return {
    mediaId: data.mediaId || '',
    permalink: data.permalink || null,
    publishedCount: data.publishedCount || files.length,
  };
}

// ============================================================================
// FACEBOOK ZERO-DOWNLOAD HELPERS (CLIPBOARD CTRL+V + 4-IN-1 COLLAGE + DIRECT SAVE)
// ============================================================================

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Não foi possível converter a imagem para PNG.'));
    }, 'image/png');
  });
}

export function canCopyImagesToClipboard(): boolean {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') return false;
  return (
    typeof navigator.clipboard?.write === 'function' &&
    typeof window.ClipboardItem !== 'undefined'
  );
}

export async function copyPngBlobToClipboard(pngBlob: Blob): Promise<boolean> {
  if (!canCopyImagesToClipboard()) return false;
  try {
    const item = new window.ClipboardItem({ 'image/png': pngBlob });
    await navigator.clipboard.write([item]);
    return true;
  } catch {
    return false;
  }
}

export async function copyPhotoUrlToClipboard(photoUrl: string): Promise<boolean> {
  if (!canCopyImagesToClipboard() || !photoUrl) return false;
  try {
    const img = await loadImage(photoUrl);
    const srcW = img.naturalWidth || img.width || 1200;
    const srcH = img.naturalHeight || img.height || 900;
    const scale = Math.min(1, 1400 / Math.max(srcW, srcH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const pngBlob = await canvasToPngBlob(canvas);
    return await copyPngBlobToClipboard(pngBlob);
  } catch {
    return false;
  }
}

function drawCoverPhotoInRect(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const imgW = img.naturalWidth || img.width;
  const imgH = img.naturalHeight || img.height;
  if (!imgW || !imgH) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  const scale = Math.max(w / imgW, h / imgH);
  const drawW = imgW * scale;
  const drawH = imgH * scale;
  const drawX = x + (w - drawW) / 2;
  const drawY = y + (h - drawH) / 2;
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();
}

/**
 * Builds a crisp 1600x1200 multi-angle collage (up to 4 best photos in 1 image)
 * so the broker can paste (Ctrl+V) or share ONE image into Facebook Groups / Feed
 * with zero downloading.
 */
export async function buildFacebookCollageImage(params: {
  vehicle: Vehicle;
  profile: BrokerProfile;
  includeInfoBanner?: boolean;
  maxTiles?: number;
}): Promise<{ file: File; pngBlob: Blob; dataUrl: string; tileCount: number }> {
  const { vehicle, profile, includeInfoBanner = true, maxTiles = 4 } = params;
  const allPhotos = getPublicVehiclePhotos(vehicle);

  // Pick diverse angles: start with lateral/side photo + cover + next distinct angles
  const chosen: InstagramPhotoItem[] = [];
  const pushUnique = (item?: InstagramPhotoItem | null) => {
    if (!item?.url) return;
    if (chosen.some((c) => c.url === item.url)) return;
    if (chosen.length < maxTiles) chosen.push(item);
  };

  pushUnique(pickLateralVehiclePhoto(vehicle));
  for (const p of allPhotos) {
    pushUnique(p);
    if (chosen.length >= maxTiles) break;
  }

  const loadedImgs: HTMLImageElement[] = [];
  for (const item of chosen) {
    try {
      const img = await loadImage(item.url);
      loadedImgs.push(img);
    } catch {
      // Skip unreadable tile
    }
  }

  if (loadedImgs.length === 0) {
    throw new Error('Nenhuma foto disponível para montar a colagem.');
  }

  const width = 1600;
  const bannerH = includeInfoBanner ? 176 : 0;
  const gridH = 1200 - bannerH;
  const height = 1200;
  const gap = 8;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  ctx.fillStyle = '#090D16';
  ctx.fillRect(0, 0, width, height);

  const count = loadedImgs.length;
  if (count === 1) {
    drawContainedPhotoWithAmbientFill(ctx, loadedImgs[0], 0, 0, width, gridH, 10);
  } else if (count === 2) {
    const tileW = (width - gap) / 2;
    drawCoverPhotoInRect(ctx, loadedImgs[0], 0, 0, tileW, gridH);
    drawCoverPhotoInRect(ctx, loadedImgs[1], tileW + gap, 0, tileW, gridH);
  } else if (count === 3) {
    const leftW = Math.round(width * 0.56);
    const rightW = width - leftW - gap;
    const rightH = (gridH - gap) / 2;
    drawCoverPhotoInRect(ctx, loadedImgs[0], 0, 0, leftW, gridH);
    drawCoverPhotoInRect(ctx, loadedImgs[1], leftW + gap, 0, rightW, rightH);
    drawCoverPhotoInRect(ctx, loadedImgs[2], leftW + gap, rightH + gap, rightW, rightH);
  } else {
    const tileW = (width - gap) / 2;
    const tileH = (gridH - gap) / 2;
    drawCoverPhotoInRect(ctx, loadedImgs[0], 0, 0, tileW, tileH);
    drawCoverPhotoInRect(ctx, loadedImgs[1], tileW + gap, 0, tileW, tileH);
    drawCoverPhotoInRect(ctx, loadedImgs[2], 0, tileH + gap, tileW, tileH);
    drawCoverPhotoInRect(ctx, loadedImgs[3], tileW + gap, tileH + gap, tileW, tileH);
  }

  if (includeInfoBanner) {
    const y0 = gridH;
    ctx.fillStyle = '#0B1120';
    ctx.fillRect(0, y0, width, bannerH);

    // Emerald top separator
    ctx.fillStyle = '#10B981';
    ctx.fillRect(0, y0, width, 5);

    const listingPrice = calculateListingPrice(vehicle);
    const priceLabel = formatListingPrice(listingPrice);
    const title = `${vehicle.brand} ${vehicle.model} ${vehicle.version || ''} ${vehicle.year}`
      .replace(/\s+/g, ' ')
      .trim();
    const specs = [
      formatMileage(vehicle.mileage),
      vehicle.transmission,
      vehicle.fuel,
      vehicle.color,
      vehicle.city || profile.city,
    ]
      .filter(Boolean)
      .join('  ·  ');

    // Left: Vehicle name + specs
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 38px ${FONT_STACK}`;
    ctx.fillText(truncateToWidth(ctx, title, 980), 42, y0 + 28);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 23px ${FONT_STACK}`;
    ctx.fillText(truncateToWidth(ctx, specs, 980), 42, y0 + 80);

    ctx.fillStyle = '#34D399';
    ctx.font = `700 20px ${FONT_STACK}`;
    ctx.fillText(
      truncateToWidth(
        ctx,
        `${profile.brandName || 'USADO FÁCIL'} · Financiamento em até 60x · Cartão`,
        980
      ),
      42,
      y0 + 122
    );

    // Right: Price + WhatsApp
    ctx.textAlign = 'right';
    ctx.fillStyle = '#34D399';
    ctx.font = `800 ${listingPrice > 0 ? 50 : 38}px ${MONO_STACK}`;
    ctx.fillText(priceLabel, width - 42, y0 + 26);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = `800 28px ${MONO_STACK}`;
    ctx.fillText(
      `WhatsApp ${profile.whatsappNumber || '(66) 99680-9480'}`,
      width - 42,
      y0 + 96
    );

    ctx.fillStyle = '#94A3B8';
    ctx.font = `600 18px ${FONT_STACK}`;
    ctx.fillText('Chame agora para simulação rápida', width - 42, y0 + 134);
  }

  const slug = slugifyFileName(`${vehicle.brand}-${vehicle.model}-${vehicle.year}`) || 'veiculo';
  const [jpegBlob, pngBlob] = await Promise.all([
    canvasToBlob(canvas, 0.92),
    canvasToPngBlob(canvas),
  ]);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  const file = new File([jpegBlob], `facebook-colagem-${slug}.jpg`, {
    type: 'image/jpeg',
  });

  return { file, pngBlob, dataUrl, tileCount: loadedImgs.length };
}

/**
 * Saves clean Marketplace JPG files directly to a chosen folder (zero unzipping)
 * or triggers direct individual JPG downloads (never a .zip that Facebook rejects).
 */
export async function saveMarketplacePhotosDirect(params: {
  files: File[];
  vehicle: Vehicle;
  caption?: string;
  directoryHandle?: PickerDirectoryHandle | null;
}): Promise<{ mode: 'directory' | 'files'; folderName: string; fileCount: number }> {
  const { files, vehicle, caption, directoryHandle } = params;
  const folderName = buildVehicleFolderName(vehicle, 'marketplace');

  if (directoryHandle) {
    try {
      const subDir = await directoryHandle.getDirectoryHandle(folderName, { create: true });
      for (const file of files) {
        const fileHandle = await subDir.getFileHandle(file.name, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(file);
        await writable.close();
      }
      if (caption && caption.trim().length > 0) {
        const captionHandle = await subDir.getFileHandle('anuncio-facebook.txt', { create: true });
        const writable = await captionHandle.createWritable();
        await writable.write(caption);
        await writable.close();
      }
      return { mode: 'directory', folderName, fileCount: files.length };
    } catch {
      cachedDesktopParentDir = null;
    }
  }

  triggerFilesDownload(files);
  return { mode: 'files', folderName, fileCount: files.length };
}

