import type { BrokerProfile, Vehicle } from '../types';
import {
  calculateListingPrice,
  formatListingPrice,
  formatMileage,
} from './formatters';

export interface InstagramPhotoItem {
  url: string;
  label: string;
}

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1350;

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

  // Subtle shadow behind uncut image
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

export async function renderInstagramCoverCanvas(
  vehicle: Vehicle,
  profile: BrokerProfile,
  coverPhotoUrl: string,
  options?: { isCarouselCover?: boolean; totalSlides?: number }
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  const listingPrice = calculateListingPrice(vehicle);
  const priceLabel = formatListingPrice(listingPrice);
  const isBelowFipe =
    listingPrice > 0 && vehicle.fipePrice > 0 && listingPrice < vehicle.fipePrice;

  // Base dark slate background
  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Top emerald accent bar
  ctx.fillStyle = '#10B981';
  ctx.fillRect(0, 0, CARD_WIDTH, 10);

  // Header bar (y: 10..112)
  const headerH = 102;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 10, CARD_WIDTH, headerH);

  // Brand name left
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `800 28px ${FONT_STACK}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const brandText = truncateToWidth(
    ctx,
    (profile.brandName || 'Classificados Paraíso-TO').toUpperCase(),
    660
  );
  ctx.fillText(brandText, 52, 62);

  // City right with small emerald indicator dot
  const cityLabel = vehicle.city || profile.city || 'Paraíso do Tocantins - TO';
  ctx.font = `600 21px ${FONT_STACK}`;
  ctx.fillStyle = '#CBD5E1';
  ctx.textAlign = 'right';
  const trimmedCity = truncateToWidth(ctx, cityLabel, 330);
  ctx.fillText(trimmedCity, CARD_WIDTH - 52, 62);

  const cityWidth = ctx.measureText(trimmedCity).width;
  ctx.fillStyle = '#10B981';
  ctx.beginPath();
  ctx.arc(CARD_WIDTH - 52 - cityWidth - 16, 62, 5, 0, Math.PI * 2);
  ctx.fill();

  // Header bottom hairline
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fillRect(0, 112, CARD_WIDTH, 1);

  // Photo stage (y: 113..905 => 792px tall, ~4:3 proportion so car/moto is big and never cropped)
  const stageY = 113;
  const stageH = 792;
  try {
    const img = await loadImage(coverPhotoUrl);
    drawContainedPhotoWithAmbientFill(ctx, img, 0, stageY, CARD_WIDTH, stageH, 10);
  } catch {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, stageY, CARD_WIDTH, stageH);
    ctx.fillStyle = '#94A3B8';
    ctx.font = `600 26px ${FONT_STACK}`;
    ctx.textAlign = 'center';
    ctx.fillText('Foto indisponível', CARD_WIDTH / 2, stageY + stageH / 2);
  }

  // Smooth fade at very bottom of photo stage into info block
  const fadeGrad = ctx.createLinearGradient(0, stageY + stageH - 96, 0, stageY + stageH);
  fadeGrad.addColorStop(0, 'rgba(11, 17, 32, 0)');
  fadeGrad.addColorStop(1, 'rgba(11, 17, 32, 1)');
  ctx.fillStyle = fadeGrad;
  ctx.fillRect(0, stageY + stageH - 96, CARD_WIDTH, 96);

  // Optional "ABAIXO DA FIPE" crisp rectangular badge top-left of photo stage
  if (isBelowFipe) {
    ctx.font = `800 20px ${FONT_STACK}`;
    const badgeText = 'ABAIXO DA FIPE';
    const badgeW = ctx.measureText(badgeText).width + 32;
    drawRoundedRect(ctx, 44, stageY + 28, badgeW, 44, 6);
    ctx.fillStyle = '#059669';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, 60, stageY + 51);
  }

  // Optional subtle swipe hint on bottom-right of photo stage when carousel has multiple slides
  if (options?.isCarouselCover && (options.totalSlides ?? 1) > 1) {
    const hintText = `ARRASTE PARA VER ${options.totalSlides} FOTOS →`;
    ctx.font = `700 18px ${FONT_STACK}`;
    const hintW = ctx.measureText(hintText).width + 28;
    const hintX = CARD_WIDTH - 44 - hintW;
    const hintY = stageY + stageH - 54;
    drawRoundedRect(ctx, hintX, hintY, hintW, 38, 6);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#F8FAFC';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(hintText, hintX + 14, hintY + 20);
  }

  // Bottom editorial info block (y: 905..1350)
  const padX = 52;
  const contentW = CARD_WIDTH - padX * 2;
  let cursorY = 934;

  // Eyebrow: BRAND · YEAR · BODY TYPE
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 22px ${FONT_STACK}`;
  const eyebrow = `${vehicle.brand.toUpperCase()}  ·  ${vehicle.year}  ·  ${vehicle.bodyType.toUpperCase()}`;
  ctx.fillText(truncateToWidth(ctx, eyebrow, contentW), padX, cursorY);
  cursorY += 34;

  // Title: Model + Version (up to 2 lines)
  const rawTitle = `${vehicle.model} ${vehicle.version}`.trim();
  const titleFontSize = rawTitle.length > 34 ? 40 : 46;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${titleFontSize}px ${FONT_STACK}`;
  const titleLines = wrapTextLines(ctx, rawTitle, contentW, 2);
  const titleLineHeight = titleFontSize + 8;
  for (const line of titleLines) {
    ctx.fillText(line, padX, cursorY);
    cursorY += titleLineHeight;
  }

  // Specs row
  cursorY += 6;
  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 24px ${FONT_STACK}`;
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
  const dividerY = 1148;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fillRect(padX, dividerY, contentW, 1.5);

  // Left: Price block
  const priceTopY = dividerY + 26;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#94A3B8';
  ctx.font = `700 18px ${FONT_STACK}`;
  ctx.fillText(
    listingPrice > 0 ? 'VALOR À VISTA / FINANCIADO' : 'CONDIÇÃO DE VENDA',
    padX,
    priceTopY
  );

  ctx.fillStyle = '#34D399';
  ctx.font = `800 ${listingPrice > 0 ? 58 : 48}px ${MONO_STACK}`;
  ctx.fillText(priceLabel, padX, priceTopY + 28);

  if (vehicle.acceptsTradeIn) {
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 19px ${FONT_STACK}`;
    ctx.fillText('Aceita troca sob avaliação · Financiamento até 60x', padX, priceTopY + 102);
  } else {
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `500 19px ${FONT_STACK}`;
    ctx.fillText('Financiamento bancário em até 60x no CPF', padX, priceTopY + 102);
  }

  // Right: WhatsApp contact box
  const ctaW = 376;
  const ctaH = 122;
  const ctaX = CARD_WIDTH - padX - ctaW;
  const ctaY = dividerY + 24;

  drawRoundedRect(ctx, ctaX, ctaY, ctaW, ctaH, 12);
  ctx.fillStyle = '#0F172A';
  ctx.fill();
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 18px ${FONT_STACK}`;
  ctx.fillText('CHAME NO WHATSAPP', ctaX + ctaW / 2, ctaY + 18);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 32px ${MONO_STACK}`;
  ctx.fillText(
    profile.whatsappNumber || '(66) 99680-9480',
    ctaX + ctaW / 2,
    ctaY + 46
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = `600 17px ${FONT_STACK}`;
  ctx.fillText('Simulação rápida pelo CPF', ctaX + ctaW / 2, ctaY + 88);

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
  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Contexto 2D indisponível.');

  const listingPrice = calculateListingPrice(vehicle);
  const priceLabel = formatListingPrice(listingPrice);

  ctx.fillStyle = '#0B1120';
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);

  // Top emerald accent bar
  ctx.fillStyle = '#10B981';
  ctx.fillRect(0, 0, CARD_WIDTH, 8);

  // Slim top bar (y: 8..96)
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 8, CARD_WIDTH, 88);

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#F8FAFC';
  ctx.font = `800 26px ${FONT_STACK}`;
  const titleText = truncateToWidth(
    ctx,
    `${vehicle.brand} ${vehicle.model} ${vehicle.year}`,
    660
  );
  ctx.fillText(titleText, 48, 52);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 28px ${MONO_STACK}`;
  ctx.fillText(priceLabel, CARD_WIDTH - 48, 52);

  // Large uncut photo stage (y: 96..1218 => 1122px tall)
  const stageY = 96;
  const stageH = 1122;
  try {
    const img = await loadImage(photoItem.url);
    drawContainedPhotoWithAmbientFill(ctx, img, 0, stageY, CARD_WIDTH, stageH, 12);
  } catch {
    ctx.fillStyle = '#1E293B';
    ctx.fillRect(0, stageY, CARD_WIDTH, stageH);
  }

  // Bottom bar (y: 1218..1350)
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 1218, CARD_WIDTH, CARD_HEIGHT - 1218);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fillRect(0, 1218, CARD_WIDTH, 1);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 24px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(ctx, profile.brandName || 'Classificados Paraíso-TO', 560),
    48,
    1244
  );

  ctx.fillStyle = '#94A3B8';
  ctx.font = `500 20px ${FONT_STACK}`;
  ctx.fillText(
    truncateToWidth(ctx, `${photoItem.label}  ·  Foto ${slideIndex + 1} de ${totalSlides}`, 560),
    48,
    1280
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = '#34D399';
  ctx.font = `800 26px ${MONO_STACK}`;
  ctx.fillText(
    `WhatsApp ${profile.whatsappNumber || '(66) 99680-9480'}`,
    CARD_WIDTH - 48,
    1248
  );

  ctx.fillStyle = '#CBD5E1';
  ctx.font = `500 19px ${FONT_STACK}`;
  ctx.fillText('Financiamento em até 60x no CPF', CARD_WIDTH - 48, 1284);

  return canvas;
}

export async function buildInstagramPostFiles(params: {
  vehicle: Vehicle;
  profile: BrokerProfile;
  coverPhotoUrl: string;
  mode: 'single' | 'carousel';
  maxCarouselSlides?: number;
  onProgress?: (done: number, total: number) => void;
}): Promise<{ files: File[]; coverDataUrl: string }> {
  const {
    vehicle,
    profile,
    coverPhotoUrl,
    mode,
    maxCarouselSlides = 10,
    onProgress,
  } = params;
  const slug = slugifyFileName(`${vehicle.brand}-${vehicle.model}-${vehicle.year}`) || 'veiculo';

  const allPhotos = getPublicVehiclePhotos(vehicle);
  const orderedPhotos: InstagramPhotoItem[] = [];

  // Ensure selected cover photo is slide 1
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

  const coverCanvas = await renderInstagramCoverCanvas(vehicle, profile, orderedPhotos[0].url, {
    isCarouselCover: mode === 'carousel' && totalSlides > 1,
    totalSlides,
  });
  const coverDataUrl = coverCanvas.toDataURL('image/jpeg', 0.9);
  const coverBlob = await canvasToBlob(coverCanvas, 0.92);

  const files: File[] = [
    new File([coverBlob], `instagram-${slug}-01-capa.jpg`, {
      type: 'image/jpeg',
    }),
  ];
  onProgress?.(1, totalSlides);

  if (mode === 'carousel' && totalSlides > 1) {
    for (let i = 1; i < totalSlides; i++) {
      const slideCanvas = await renderInstagramDetailSlideCanvas(
        vehicle,
        profile,
        orderedPhotos[i],
        i,
        totalSlides
      );
      const slideBlob = await canvasToBlob(slideCanvas, 0.9);
      const num = String(i + 1).padStart(2, '0');
      files.push(
        new File([slideBlob], `instagram-${slug}-${num}.jpg`, {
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
      setTimeout(() => URL.revokeObjectURL(url), 3000);
    }, index * 260);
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

  // Fire clipboard copy without delaying user gesture for native share
  let copiedCaption = false;
  const copyPromise =
    typeof navigator !== 'undefined' && navigator.clipboard?.writeText
      ? navigator.clipboard
          .writeText(caption)
          .then(() => {
            copiedCaption = true;
          })
          .catch(() => {
            copiedCaption = false;
          })
      : Promise.resolve();

  if (canUseNativeFileShare(files)) {
    try {
      // On iOS, sharing only { files } keeps the Share Sheet strictly in image mode
      // ("Salvar X Imagens" / Instagram) while the caption is already copied to clipboard.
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
      // Fall through to direct download on unsupported/iframe restriction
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
}): Promise<{ mediaId: string; permalink: string | null; publishedCount: number }> {
  const { files, caption, brokerSessionToken } = params;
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
