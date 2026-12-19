export interface PlateCorners {
  tlX: number;
  tlY: number;
  trX: number;
  trY: number;
  brX: number;
  brY: number;
  blX: number;
  blY: number;
}

export interface ProtectedRegion {
  type: 'contact' | 'plate';
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  label: string;
  isMainVehicle?: boolean;
  corners?: PlateCorners;
}

export interface AutoProtectionResult {
  publicDataUrl: string;
  originalDataUrl?: string;
  regions: ProtectedRegion[];
  contactCount: number;
  plateCount: number;
  error?: string;
}

function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1].toLowerCase(), base64: match[2] };
}

/**
 * Converts a root-relative image URL or data URL into a compact JPEG data URL
 * optimized for fast network upload to the vision detection endpoint.
 */
async function ensureCompactAnalysisJpeg(sourceUrl: string, maxDim = 768): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => reject(new Error('Falha ao carregar imagem para análise'));
    img.onload = () => {
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas indisponível'));
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.7));
    };
    img.src = sourceUrl;
  });
}

export interface BatchDetectionResult {
  results: ProtectedRegion[][];
  rateLimited?: boolean;
  retryAfterSeconds?: number;
  error?: string;
}

export async function detectSensitivePhotoRegions(
  sourceUrl: string
): Promise<{ regions: ProtectedRegion[]; rateLimited?: boolean; retryAfterSeconds?: number; error?: string }> {
  try {
    const dataUrl = await ensureCompactAnalysisJpeg(sourceUrl, 768);
    const parsed = parseDataUrl(dataUrl);
    if (!parsed) {
      return { regions: [], error: 'Formato de imagem não suportado.' };
    }

    const response = await fetch('/api/protect-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: parsed.base64,
        mimeType: parsed.mimeType,
      }),
    });

    const data = (await response.json()) as {
      regions?: ProtectedRegion[];
      retryAfterSeconds?: number;
      error?: string;
    };

    if (!response.ok) {
      return {
        regions: [],
        rateLimited: response.status === 429,
        retryAfterSeconds: data.retryAfterSeconds,
        error: data.error || 'Não foi possível verificar a imagem automaticamente.',
      };
    }

    return { regions: Array.isArray(data.regions) ? data.regions : [] };
  } catch {
    return {
      regions: [],
      error: 'Erro de conexão ao verificar a imagem.',
    };
  }
}

export async function detectSensitivePhotoRegionsBatch(
  sourceUrls: string[]
): Promise<BatchDetectionResult> {
  if (sourceUrls.length === 0) return { results: [] };

  const allResults: ProtectedRegion[][] = sourceUrls.map(() => []);
  const CHUNK_SIZE = 6;

  for (let start = 0; start < sourceUrls.length; start += CHUNK_SIZE) {
    const chunkUrls = sourceUrls.slice(start, start + CHUNK_SIZE);
    const payloadImages: Array<{ base64: string; mimeType: string }> = [];
    const chunkMap: number[] = [];

    for (let i = 0; i < chunkUrls.length; i++) {
      try {
        const jpeg = await ensureCompactAnalysisJpeg(chunkUrls[i], 640);
        const parsed = parseDataUrl(jpeg);
        if (parsed) {
          payloadImages.push({ base64: parsed.base64, mimeType: parsed.mimeType });
          chunkMap.push(start + i);
        }
      } catch {
        // Ignore unreadable frame
      }
    }

    if (payloadImages.length === 0) continue;

    try {
      const response = await fetch('/api/protect-photos-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ images: payloadImages }),
      });

      const data = (await response.json()) as {
        results?: ProtectedRegion[][];
        retryAfterSeconds?: number;
        error?: string;
      };

      if (!response.ok) {
        return {
          results: allResults,
          rateLimited: response.status === 429,
          retryAfterSeconds: data.retryAfterSeconds,
          error: data.error || 'Não foi possível analisar as fotos automaticamente.',
        };
      }

      if (Array.isArray(data.results)) {
        data.results.forEach((regions, idx) => {
          const origIdx = chunkMap[idx];
          if (typeof origIdx === 'number' && Array.isArray(regions)) {
            allResults[origIdx] = regions;
          }
        });
      }
    } catch {
      return {
        results: allResults,
        error: 'Erro de conexão ao verificar as imagens.',
      };
    }
  }

  return { results: allResults };
}

export function formatPlateWhatsapp(rawPhone?: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (digits.length === 11) {
    return `${digits.slice(0, 2)} ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 2)} ${digits.slice(2, 6)} ${digits.slice(6)}`;
  }
  return '66 99680 9480';
}

export const DEFAULT_PLATE_BRAND_HEADER = 'USADO FÁCIL';
export const DEFAULT_PLATE_HANDLE = '@USADOFACILPSO';

export interface QuadPoint {
  x: number;
  y: number;
}

function createBrandedPlateCanvas(
  mainText = DEFAULT_PLATE_HANDLE,
  headerText = DEFAULT_PLATE_BRAND_HEADER
): HTMLCanvasElement {
  const plateW = 560;
  const plateH = 210;
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = plateW;
  plateCanvas.height = plateH;
  const pctx = plateCanvas.getContext('2d');
  if (!pctx) return plateCanvas;

  // Deep obsidian/slate base
  pctx.fillStyle = '#0B1120';
  pctx.fillRect(0, 0, plateW, plateH);

  // Mercosul-inspired royal blue top accent bar
  const barH = 26;
  pctx.fillStyle = '#1D4ED8';
  pctx.fillRect(0, 0, plateW, barH);

  // Crisp silver showroom border
  pctx.strokeStyle = '#94A3B8';
  pctx.lineWidth = 6;
  pctx.strokeRect(3, 3, plateW - 6, plateH - 6);

  const centerX = plateW / 2;
  const maxTextW = plateW * 0.9;
  pctx.textAlign = 'center';
  pctx.textBaseline = 'middle';

  // Line 1: Brand header ("USADO FÁCIL") centered
  let headerSize = 42;
  pctx.font = `800 ${headerSize}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;
  const measuredHeader = pctx.measureText(headerText).width;
  if (measuredHeader > maxTextW && measuredHeader > 0) {
    headerSize = Math.max(22, Math.floor(headerSize * (maxTextW / measuredHeader)));
    pctx.font = `800 ${headerSize}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;
  }
  pctx.fillStyle = '#60A5FA';
  pctx.fillText(headerText, centerX, 78, maxTextW);

  // Line 2: "@USADOFACILPSO" bold pure white centered directly below
  let mainSize = 56;
  pctx.font = `800 ${mainSize}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;
  const measuredMain = pctx.measureText(mainText).width;
  if (measuredMain > maxTextW && measuredMain > 0) {
    mainSize = Math.max(24, Math.floor(mainSize * (maxTextW / measuredMain)));
    pctx.font = `800 ${mainSize}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;
  }
  pctx.fillStyle = '#FFFFFF';
  pctx.fillText(mainText, centerX, 148, maxTextW);

  return plateCanvas;
}

/**
 * Warps the high-resolution branded plate cleanly onto any 3D perspective quadrilateral
 * (tl, tr, br, bl in destination canvas pixels) via exact projective homography.
 */
export function drawPerspectivePlateStamp(
  ctx: CanvasRenderingContext2D,
  quad: [QuadPoint, QuadPoint, QuadPoint, QuadPoint],
  mainText = DEFAULT_PLATE_HANDLE,
  headerText = DEFAULT_PLATE_BRAND_HEADER
): boolean {
  const [p0, p1, p2, p3] = quad;
  const canvasW = ctx.canvas.width;
  const canvasH = ctx.canvas.height;

  // Compute closed-form unit square -> quad projective transform M
  const dx1 = p1.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dx2 = p3.x - p2.x;
  const dy2 = p3.y - p2.y;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const denom = dx1 * dy2 - dy1 * dx2;
  if (Math.abs(denom) < 1e-4) return false;

  let g = 0;
  let h = 0;
  if (Math.abs(sx) > 1e-4 || Math.abs(sy) > 1e-4) {
    g = (sx * dy2 - sy * dx2) / denom;
    h = (dx1 * sy - dy1 * sx) / denom;
  }

  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + h * p3.x;
  const c = p0.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + h * p3.y;
  const f = p0.y;

  // Adjugate (inverse up to scale) of 3x3 matrix M = [[a,b,c],[d,e,f],[g,h,1]]
  const i00 = e - f * h;
  const i01 = c * h - b;
  const i02 = b * f - c * e;
  const i10 = f * g - d;
  const i11 = a - c * g;
  const i12 = c * d - a * f;
  const i20 = d * h - e * g;
  const i21 = b * g - a * h;
  const i22 = a * e - b * d;

  const minX = Math.max(0, Math.floor(Math.min(p0.x, p1.x, p2.x, p3.x)) - 2);
  const minY = Math.max(0, Math.floor(Math.min(p0.y, p1.y, p2.y, p3.y)) - 2);
  const maxX = Math.min(canvasW - 1, Math.ceil(Math.max(p0.x, p1.x, p2.x, p3.x)) + 2);
  const maxY = Math.min(canvasH - 1, Math.ceil(Math.max(p0.y, p1.y, p2.y, p3.y)) + 2);

  const boxW = maxX - minX + 1;
  const boxH = maxY - minY + 1;
  if (boxW < 4 || boxH < 4) return false;

  const plateCanvas = createBrandedPlateCanvas(mainText, headerText);
  const srcW = plateCanvas.width;
  const srcH = plateCanvas.height;
  const pctx = plateCanvas.getContext('2d');
  if (!pctx) return false;

  const srcData = pctx.getImageData(0, 0, srcW, srcH).data;
  const dstImg = ctx.getImageData(minX, minY, boxW, boxH);
  const dstData = dstImg.data;

  const quadW = Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y));
  const quadH = Math.max(8, Math.hypot(p3.x - p0.x, p3.y - p0.y));
  const featherU = Math.min(0.04, 1.1 / quadW);
  const featherV = Math.min(0.06, 1.1 / quadH);

  for (let py = 0; py < boxH; py++) {
    const y = minY + py + 0.5;
    for (let px = 0; px < boxW; px++) {
      const x = minX + px + 0.5;
      const w = i20 * x + i21 * y + i22;
      if (Math.abs(w) < 1e-8) continue;

      const u = (i00 * x + i01 * y + i02) / w;
      const v = (i10 * x + i11 * y + i12) / w;

      if (u < -featherU || u > 1 + featherU || v < -featherV || v > 1 + featherV) {
        continue;
      }

      // Smooth 1px edge feathering
      const alphaU =
        u < 0 ? 1 + u / featherU : u > 1 ? 1 - (u - 1) / featherU : 1;
      const alphaV =
        v < 0 ? 1 + v / featherV : v > 1 ? 1 - (v - 1) / featherV : 1;
      const alpha = Math.max(0, Math.min(1, Math.min(alphaU, alphaV)));
      if (alpha <= 0.01) continue;

      const clampedU = Math.max(0, Math.min(0.9999, u));
      const clampedV = Math.max(0, Math.min(0.9999, v));

      const sxFloat = clampedU * (srcW - 1);
      const syFloat = clampedV * (srcH - 1);
      const x0 = Math.floor(sxFloat);
      const y0 = Math.floor(syFloat);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const y1 = Math.min(srcH - 1, y0 + 1);
      const fx = sxFloat - x0;
      const fy = syFloat - y0;

      const idx00 = (y0 * srcW + x0) * 4;
      const idx10 = (y0 * srcW + x1) * 4;
      const idx01 = (y1 * srcW + x0) * 4;
      const idx11 = (y1 * srcW + x1) * 4;

      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const sr = srcData[idx00] * w00 + srcData[idx10] * w10 + srcData[idx01] * w01 + srcData[idx11] * w11;
      const sg = srcData[idx00 + 1] * w00 + srcData[idx10 + 1] * w10 + srcData[idx01 + 1] * w01 + srcData[idx11 + 1] * w11;
      const sb = srcData[idx00 + 2] * w00 + srcData[idx10 + 2] * w10 + srcData[idx01 + 2] * w01 + srcData[idx11 + 2] * w11;

      const dIdx = (py * boxW + px) * 4;
      if (alpha >= 0.99) {
        dstData[dIdx] = sr;
        dstData[dIdx + 1] = sg;
        dstData[dIdx + 2] = sb;
        dstData[dIdx + 3] = 255;
      } else {
        const invA = 1 - alpha;
        dstData[dIdx] = sr * alpha + dstData[dIdx] * invA;
        dstData[dIdx + 1] = sg * alpha + dstData[dIdx + 1] * invA;
        dstData[dIdx + 2] = sb * alpha + dstData[dIdx + 2] * invA;
        dstData[dIdx + 3] = 255;
      }
    }
  }

  ctx.putImageData(dstImg, minX, minY);
  return true;
}

/**
 * Draws the branded dark showroom plate cover with the brand header centered above the handle.
 */
export function drawBrandedPlateStamp(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  mainText = DEFAULT_PLATE_HANDLE,
  headerText = DEFAULT_PLATE_BRAND_HEADER
): void {
  // Never allow a giant 1:1 square stamp when only a bounding box is available
  let targetY = ry;
  let targetH = rh;
  if (rw > 0 && rh > 0 && rw / rh < 1.7) {
    targetH = Math.max(12, Math.round(rw / 2.35));
    targetY = Math.round(ry + (rh - targetH) / 2);
  }

  const drawn = drawPerspectivePlateStamp(
    ctx,
    [
      { x: rx, y: targetY },
      { x: rx + rw, y: targetY },
      { x: rx + rw, y: targetY + targetH },
      { x: rx, y: targetY + targetH },
    ],
    mainText,
    headerText
  );
  if (drawn) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(rx, targetY, rw, targetH);
  ctx.clip();
  const plateCanvas = createBrandedPlateCanvas(mainText, headerText);
  ctx.drawImage(plateCanvas, rx, targetY, rw, targetH);
  ctx.restore();
}

function blurImageRect(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): void {
  const temp = document.createElement('canvas');
  const smallW = Math.max(4, Math.round(rw / 16));
  const smallH = Math.max(4, Math.round(rh / 16));
  temp.width = smallW;
  temp.height = smallH;
  const tctx = temp.getContext('2d');
  if (tctx) {
    tctx.drawImage(canvas, rx, ry, rw, rh, 0, 0, smallW, smallH);
    ctx.save();
    ctx.beginPath();
    ctx.rect(rx, ry, rw, rh);
    ctx.clip();
    ctx.filter = 'blur(10px)';
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(temp, 0, 0, smallW, smallH, rx - 10, ry - 10, rw + 20, rh + 20);
    ctx.filter = 'none';
    ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
    ctx.fillRect(rx, ry, rw, rh);
    ctx.restore();
  } else {
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(rx, ry, rw, rh);
  }
}

/**
 * Applies blur to detected external contacts/background cars and a 3D perspective-fitted plate cover with USADO FÁCIL + @USADOFACILPSO to the main vehicle's plates.
 */
export async function applyPrivacyMasksToImage(
  sourceUrl: string,
  regions: ProtectedRegion[],
  plateMainText = DEFAULT_PLATE_HANDLE,
  plateHeaderText = DEFAULT_PLATE_BRAND_HEADER
): Promise<string> {
  if (regions.length === 0) return sourceUrl;

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => reject(new Error('Falha ao carregar imagem para aplicar proteção'));
    img.onload = () => {
      const maxDim = 1440;
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas indisponível'));
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);

      for (const region of regions) {
        const padX = region.type === 'contact' || region.isMainVehicle === false ? 8 : 3;
        const padY = region.type === 'contact' || region.isMainVehicle === false ? 8 : 3;
        const rx = Math.max(0, Math.floor((region.xmin / 1000) * width) - padX);
        const ry = Math.max(0, Math.floor((region.ymin / 1000) * height) - padY);
        const rx2 = Math.min(width, Math.ceil((region.xmax / 1000) * width) + padX);
        const ry2 = Math.min(height, Math.ceil((region.ymax / 1000) * height) + padY);
        const rw = Math.max(4, rx2 - rx);
        const rh = Math.max(4, ry2 - ry);

        if (region.type === 'plate' && region.isMainVehicle !== false) {
          if (region.corners) {
            let quad: [QuadPoint, QuadPoint, QuadPoint, QuadPoint] = [
              { x: (region.corners.tlX / 1000) * width, y: (region.corners.tlY / 1000) * height },
              { x: (region.corners.trX / 1000) * width, y: (region.corners.trY / 1000) * height },
              { x: (region.corners.brX / 1000) * width, y: (region.corners.brY / 1000) * height },
              { x: (region.corners.blX / 1000) * width, y: (region.corners.blY / 1000) * height },
            ];

            // Safety guard: if an imported photo had an oversized square blur box, slim height along the side edges to authentic ~2.35:1 plate shape
            const avgW =
              (Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y) +
                Math.hypot(quad[2].x - quad[3].x, quad[2].y - quad[3].y)) /
              2;
            const leftH = Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y);
            const rightH = Math.hypot(quad[2].x - quad[1].x, quad[2].y - quad[1].y);
            const avgH = (leftH + rightH) / 2;
            if (avgH > 4 && avgW / avgH < 1.7) {
              const targetRatio = Math.min(1, (avgW / 2.35) / avgH);
              const midL = { x: (quad[0].x + quad[3].x) / 2, y: (quad[0].y + quad[3].y) / 2 };
              const midR = { x: (quad[1].x + quad[2].x) / 2, y: (quad[1].y + quad[2].y) / 2 };
              quad = [
                {
                  x: midL.x + (quad[0].x - midL.x) * targetRatio,
                  y: midL.y + (quad[0].y - midL.y) * targetRatio,
                },
                {
                  x: midR.x + (quad[1].x - midR.x) * targetRatio,
                  y: midR.y + (quad[1].y - midR.y) * targetRatio,
                },
                {
                  x: midR.x + (quad[2].x - midR.x) * targetRatio,
                  y: midR.y + (quad[2].y - midR.y) * targetRatio,
                },
                {
                  x: midL.x + (quad[3].x - midL.x) * targetRatio,
                  y: midL.y + (quad[3].y - midL.y) * targetRatio,
                },
              ];
            }

            // Gently pad quad 2px outward from centroid so plate border sits cleanly over edges
            const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
            const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
            const paddedQuad = quad.map((pt) => {
              const dx = pt.x - cx;
              const dy = pt.y - cy;
              const dist = Math.hypot(dx, dy) || 1;
              return { x: pt.x + (dx / dist) * 2, y: pt.y + (dy / dist) * 2 };
            }) as [QuadPoint, QuadPoint, QuadPoint, QuadPoint];

            const ok = drawPerspectivePlateStamp(
              ctx,
              paddedQuad,
              plateMainText,
              plateHeaderText
            );
            if (!ok) {
              drawBrandedPlateStamp(ctx, rx, ry, rw, rh, plateMainText, plateHeaderText);
            }
          } else {
            drawBrandedPlateStamp(ctx, rx, ry, rw, rh, plateMainText, plateHeaderText);
          }
        } else {
          // Blur external signs/contacts and background parked cars' plates
          blurImageRect(ctx, canvas, rx, ry, rw, rh);
        }
      }

      resolve(canvas.toDataURL('image/jpeg', 0.90));
    };
    img.src = sourceUrl;
  });
}

export async function autoProtectUploadedPhoto(
  originalDataUrl: string,
  plateMainText = DEFAULT_PLATE_HANDLE,
  plateHeaderText = DEFAULT_PLATE_BRAND_HEADER
): Promise<AutoProtectionResult> {
  const { regions, error } = await detectSensitivePhotoRegions(originalDataUrl);
  if (error || regions.length === 0) {
    return {
      publicDataUrl: originalDataUrl,
      regions: [],
      contactCount: 0,
      plateCount: 0,
      error,
    };
  }

  try {
    const resolvedMain = plateMainText?.trim() || DEFAULT_PLATE_HANDLE;
    const publicDataUrl = await applyPrivacyMasksToImage(
      originalDataUrl,
      regions,
      resolvedMain,
      plateHeaderText
    );
    const contactCount = regions.filter((r) => r.type === 'contact').length;
    const plateCount = regions.filter((r) => r.type === 'plate').length;
    return {
      publicDataUrl,
      originalDataUrl,
      regions,
      contactCount,
      plateCount,
    };
  } catch {
    return {
      publicDataUrl: originalDataUrl,
      regions: [],
      contactCount: 0,
      plateCount: 0,
      error: 'Não foi possível aplicar a proteção na imagem.',
    };
  }
}

export function isLikelyInteriorPhotoLabel(label?: string): boolean {
  if (!label) return false;
  const lower = label.toLowerCase();
  return (
    lower.includes('painel') ||
    lower.includes('banco') ||
    lower.includes('hodometro') ||
    lower.includes('hodômetro') ||
    lower.includes('porta comando') ||
    lower.includes('porta-comando') ||
    lower.includes('volante') ||
    lower.includes('motor') ||
    lower.includes('chassi')
  );
}

export async function autoProtectPhotosBatch(
  items: Array<{ sourceUrl: string; label?: string }>,
  plateMainText = DEFAULT_PLATE_HANDLE,
  plateHeaderText = DEFAULT_PLATE_BRAND_HEADER
): Promise<{
  results: AutoProtectionResult[];
  rateLimited?: boolean;
  retryAfterSeconds?: number;
  error?: string;
}> {
  const results: AutoProtectionResult[] = items.map((item) => ({
    publicDataUrl: item.sourceUrl,
    regions: [],
    contactCount: 0,
    plateCount: 0,
  }));

  // Only send photos likely to contain exterior plates/contacts (always include index 0 cover)
  const targetIndices = items
    .map((item, idx) => ({ item, idx }))
    .filter(({ item, idx }) => idx === 0 || !isLikelyInteriorPhotoLabel(item.label))
    .map(({ idx }) => idx);

  if (targetIndices.length === 0) {
    return { results };
  }

  const batchDetection = await detectSensitivePhotoRegionsBatch(
    targetIndices.map((idx) => items[idx].sourceUrl)
  );

  const resolvedMain = plateMainText?.trim() || DEFAULT_PLATE_HANDLE;

  for (let i = 0; i < targetIndices.length; i++) {
    const origIdx = targetIndices[i];
    const regions = batchDetection.results[i] ?? [];
    if (regions.length === 0) continue;

    try {
      const publicDataUrl = await applyPrivacyMasksToImage(
        items[origIdx].sourceUrl,
        regions,
        resolvedMain,
        plateHeaderText
      );
      results[origIdx] = {
        publicDataUrl,
        originalDataUrl: items[origIdx].sourceUrl,
        regions,
        contactCount: regions.filter((r) => r.type === 'contact').length,
        plateCount: regions.filter((r) => r.type === 'plate').length,
      };
    } catch {
      // Keep original on mask failure
    }
  }

  return {
    results,
    rateLimited: batchDetection.rateLimited,
    retryAfterSeconds: batchDetection.retryAfterSeconds,
    error: batchDetection.error,
  };
}

export interface QuickVehicleAnalysis {
  brand?: string;
  model?: string;
  version?: string;
  year?: number;
  mileage?: number;
  transmission?: 'Automático' | 'CVT' | 'Manual';
  fuel?: 'Flex' | 'Gasolina' | 'Híbrido' | 'Diesel';
  color?: string;
  bodyType?: 'SUV' | 'Sedan' | 'Hatch' | 'Picape' | 'Caminhão' | 'Moto';
  licensePlate?: string;
  highlights?: string[];
  error?: string;
}

/**
 * Analyzes up to 4 representative photos in a single fast call to pre-fill vehicle specs and description.
 */
export async function quickAnalyzeVehiclePhotos(
  photoUrls: string[],
  hint?: string
): Promise<QuickVehicleAnalysis> {
  if (photoUrls.length === 0) {
    return { error: 'Adicione pelo menos 1 foto primeiro.' };
  }

  // Pick up to 4 diverse frames (cover, exterior/rear, interior, odometer/last)
  const selectedIndices = new Set<number>([0]);
  if (photoUrls.length > 1) selectedIndices.add(photoUrls.length - 1);
  if (photoUrls.length > 2) selectedIndices.add(Math.floor(photoUrls.length / 2));
  if (photoUrls.length > 3) selectedIndices.add(Math.min(2, photoUrls.length - 2));
  const picked = Array.from(selectedIndices)
    .slice(0, 4)
    .map((idx) => photoUrls[idx]);

  try {
    const compactImages = await Promise.all(
      picked.map(async (url) => {
        const jpeg = await ensureCompactAnalysisJpeg(url, 720);
        const parsed = parseDataUrl(jpeg);
        return parsed ? { base64: parsed.base64, mimeType: parsed.mimeType } : null;
      })
    );
    const validImages = compactImages.filter(
      (item): item is { base64: string; mimeType: string } => Boolean(item)
    );
    if (validImages.length === 0) {
      return { error: 'Nenhuma foto válida para leitura.' };
    }

    const res = await fetch('/api/quick-describe-vehicle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ images: validImages, hint }),
    });
    const data = (await res.json()) as QuickVehicleAnalysis;
    if (!res.ok) {
      return { error: data.error || 'Não foi possível preencher automaticamente.' };
    }
    return data;
  } catch {
    return { error: 'Erro de conexão ao ler as fotos.' };
  }
}

/**
 * Strips phone numbers, WhatsApp numbers, emails, @handles and external links from
 * seller-written vehicle descriptions so sellers cannot bypass the platform.
 */
export function sanitizePublicDescription(text: string): {
  cleanedText: string;
  hadBlockedContacts: boolean;
} {
  let hadBlockedContacts = false;
  let result = text;

  const patterns: RegExp[] = [
    // Brazilian phone / WhatsApp numbers (with or without DDD, +55, spaces, dots, dashes)
    /(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?(?:9\s*)?\d{4}[\s.-]?\d{4}/g,
    // Emails
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    // Social handles (@usuario)
    /(?:^|\s)@[a-zA-Z0-9._]{3,30}\b/g,
    // URLs / wa.me / instagram / domains
    /(?:https?:\/\/|www\.)\S+|\b(?:wa\.me|instagram\.com|facebook\.com|bit\.ly)\/\S*/gi,
  ];

  for (const regex of patterns) {
    result = result.replace(regex, (match) => {
      // Avoid blocking simple mileage/year patterns like "188.109" or "2015" (handled because regex needs 8+ digits)
      const digitsOnly = match.replace(/\D/g, '');
      if (regex === patterns[0] && digitsOnly.length < 8) {
        return match;
      }
      hadBlockedContacts = true;
      return ' [contato ocultado] ';
    });
  }

  const cleanedLines = result
    .split('\n')
    .map((line) => line.replace(/\s{2,}/g, ' ').trim())
    .filter((line) => line.length > 0 && line !== '[contato ocultado]');

  return {
    cleanedText: cleanedLines.join('\n'),
    hadBlockedContacts,
  };
}
