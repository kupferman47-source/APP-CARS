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
        });
      }
    }
  }

  if (vehicle.imageUrl && !seen.has(vehicle.imageUrl)) {
    items.unshift({
      url: vehicle.imageUrl,
      label: 'Foto principal',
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
    (profile.brandName || 'Classificados Paraíso-TO').toUpperCase(),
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
    truncateToWidth(ctx, profile.brandName || 'Classificados Paraíso-TO', 540),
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
      (profile.brandName || 'Classificados Paraíso-TO').toUpperCase(),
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
      `${profile.brandName || 'Classificados Paraíso-TO'} · ${profile.city || 'Paraíso-TO'}`,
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
    truncateToWidth(ctx, profile.brandName || 'Classificados Paraíso-TO', 520),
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

export function triggerFilesDownload(files: File[]): void {
  files.forEach((file, index) => {
    setTimeout(() => {
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, index * 320);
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

export function canUseNativeFileShare(files: File[]): boolean {
  if (!isMobileShareDevice()) return false;
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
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

  let copiedCaption = false;
  const copyPromise = copyTextSafely(caption).then((ok) => {
    copiedCaption = ok;
  });

  if (canUseNativeFileShare(files)) {
    try {
      const shareData: ShareData = isIOSDevice()
        ? { files, title }
        : { files, title, text: caption };
      await navigator.share(shareData);
      await copyPromise;
      return { mode: 'shared', copiedCaption };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        await copyPromise;
        return { mode: 'cancelled', copiedCaption };
      }
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        await copyPromise;
        return { mode: 'needs_tap', copiedCaption };
      }
    }
  }

  await copyPromise;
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
