import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BASE64_LENGTH = 6_500_000;
const MAX_IG_IMAGES = 10;
const MAX_IG_IMAGE_BYTES = 4_500_000;
const TEMP_MEDIA_TTL_MS = 10 * 60 * 1000;
const MAX_TEMP_MEDIA_ITEMS = 60;
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const META_GRAPH_BASE = 'https://graph.facebook.com/v22.0';

interface PlateCorners {
  tlX: number;
  tlY: number;
  trX: number;
  trY: number;
  brX: number;
  brY: number;
  blX: number;
  blY: number;
}

interface DetectedRegion {
  type: 'contact' | 'plate';
  ymin: number;
  xmin: number;
  ymax: number;
  xmax: number;
  label: string;
  isMainVehicle?: boolean;
  corners?: PlateCorners;
}

interface TempMediaEntry {
  buffer: Buffer;
  expiresAt: number;
}

const tempMediaStore = new Map<string, TempMediaEntry>();
const brokerSessions = new Map<string, number>();
const authAttempts = new Map<string, { count: number; resetAt: number }>();
const defaultPinSalt = crypto.randomBytes(16).toString('hex');
let claimedPinRecord: { salt: string; hashHex: string } | null = {
  salt: defaultPinSalt,
  hashHex: hashPin('320810', defaultPinSalt),
};
let cachedIgProfile: { accountId: string; username?: string; name?: string; expiresAt: number } | null = null;

function timingSafeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPin(pin: string, salt: string): string {
  return crypto.scryptSync(pin, salt, 32).toString('hex');
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function checkAuthRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    return true;
  }
  return entry.count < 12;
}

function recordAuthFailure(ip: string): void {
  const now = Date.now();
  const entry = authAttempts.get(ip);
  if (!entry || entry.resetAt <= now) {
    authAttempts.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
  } else {
    entry.count += 1;
  }
}

function clearAuthFailures(ip: string): void {
  authAttempts.delete(ip);
}

function issueBrokerSession(): string {
  const now = Date.now();
  for (const [tok, exp] of brokerSessions.entries()) {
    if (exp <= now) brokerSessions.delete(tok);
  }
  const token = crypto.randomBytes(32).toString('hex');
  brokerSessions.set(token, now + SESSION_TTL_MS);
  return token;
}

function verifyBrokerSession(req: Request): boolean {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return false;
  }
  const token = authHeader.slice(7).trim();
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const expiresAt = brokerSessions.get(token);
  if (!expiresAt || expiresAt <= Date.now()) {
    brokerSessions.delete(token);
    return false;
  }
  return true;
}

function pruneTempMedia(): void {
  const now = Date.now();
  for (const [id, entry] of tempMediaStore.entries()) {
    if (entry.expiresAt <= now) {
      tempMediaStore.delete(id);
    }
  }
  while (tempMediaStore.size >= MAX_TEMP_MEDIA_ITEMS) {
    const oldestKey = tempMediaStore.keys().next().value;
    if (!oldestKey) break;
    tempMediaStore.delete(oldestKey);
  }
}

function parseJpegBase64(input: string): Buffer | null {
  const cleaned = input.replace(/^data:image\/jpeg;base64,/i, '').trim();
  if (!cleaned || cleaned.length > MAX_IG_IMAGE_BYTES * 1.4) {
    return null;
  }
  const buf = Buffer.from(cleaned, 'base64');
  if (buf.length < 100 || buf.length > MAX_IG_IMAGE_BYTES) {
    return null;
  }
  // Verify JPEG SOI magic bytes (FF D8 FF)
  if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) {
    return null;
  }
  return buf;
}

function resolvePublicBaseUrl(req: Request): string | null {
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl && envUrl !== 'MY_APP_URL') {
    try {
      const parsed = new URL(envUrl);
      if (
        parsed.protocol === 'https:' &&
        !isPrivateHost(parsed.hostname)
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall through to forwarded host
    }
  }

  const forwardedHost =
    (typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '') ||
    (typeof req.headers.host === 'string' ? req.headers.host.trim() : '');

  if (forwardedHost && /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(forwardedHost)) {
    const hostOnly = forwardedHost.split(':')[0].toLowerCase();
    if (!isPrivateHost(hostOnly)) {
      return `https://${forwardedHost}`;
    }
  }

  return null;
}

function isPrivateHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.startsWith('10.') ||
    lower.startsWith('192.168.') ||
    lower.startsWith('169.254.')
  ) {
    return true;
  }
  const match172 = /^172\.(\d+)\./.exec(lower);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function getMetaInstagramConfig(): {
  accessToken: string | null;
  accountId: string | null;
  missing: string[];
} {
  const rawToken = process.env.META_INSTAGRAM_ACCESS_TOKEN?.trim() || '';
  const rawAccountId = process.env.META_INSTAGRAM_ACCOUNT_ID?.trim() || '';
  const validToken = rawToken.length >= 20 ? rawToken : null;
  const validAccountId = /^\d{5,30}$/.test(rawAccountId) ? rawAccountId : null;

  const missing: string[] = [];
  if (!validToken) missing.push('META_INSTAGRAM_ACCESS_TOKEN');
  if (!validAccountId) missing.push('META_INSTAGRAM_ACCOUNT_ID');

  return { accessToken: validToken, accountId: validAccountId, missing };
}

async function metaGraphRequest<T>(
  endpoint: string,
  options: { method?: 'GET' | 'POST'; params?: Record<string, string>; accessToken: string }
): Promise<T> {
  const method = options.method ?? 'GET';
  const search = new URLSearchParams(options.params ?? {});
  search.set('access_token', options.accessToken);

  const url =
    method === 'GET'
      ? `${META_GRAPH_BASE}${endpoint}?${search.toString()}`
      : `${META_GRAPH_BASE}${endpoint}`;

  const response = await fetch(url, {
    method,
    headers:
      method === 'POST'
        ? { 'Content-Type': 'application/x-www-form-urlencoded' }
        : undefined,
    body: method === 'POST' ? search.toString() : undefined,
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok || data.error) {
    const errObj = (data.error ?? {}) as Record<string, unknown>;
    const rawMsg =
      typeof errObj.message === 'string'
        ? errObj.message
        : `Erro HTTP ${response.status} na API da Meta.`;
    const code = typeof errObj.code === 'number' ? errObj.code : undefined;
    const subcode = typeof errObj.error_subcode === 'number' ? errObj.error_subcode : undefined;
    const err = new Error(rawMsg) as Error & { metaCode?: number; metaSubcode?: number };
    err.metaCode = code;
    err.metaSubcode = subcode;
    throw err;
  }

  return data as T;
}

async function waitForContainerReady(
  containerId: string,
  accessToken: string,
  maxWaitMs = 20_000
): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const status = await metaGraphRequest<{ status_code?: string; status?: string }>(
      `/${containerId}`,
      {
        method: 'GET',
        params: { fields: 'status_code,status' },
        accessToken,
      }
    );
    if (status.status_code === 'FINISHED' || status.status_code === 'PUBLISHED') {
      return;
    }
    if (status.status_code === 'ERROR' || status.status_code === 'EXPIRED') {
      throw new Error(
        `A Meta não conseguiu processar a imagem (${status.status || status.status_code}).`
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 1200));
  }
  throw new Error('Tempo limite aguardando o processamento das imagens pelo Instagram.');
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function clampCoord(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1000, Math.round(n)));
}

function formatSingleLineError(err: unknown): string {
  if (!err) return 'Erro desconhecido';
  if (typeof err === 'string') return err.replace(/\s+/g, ' ').trim().slice(0, 260);
  if (typeof err === 'object') {
    const rec = err as Record<string, unknown>;
    const nested =
      rec.error && typeof rec.error === 'object'
        ? (rec.error as Record<string, unknown>)
        : null;
    const status = rec.status ?? rec.statusCode ?? nested?.code ?? nested?.status;
    const msg =
      (typeof nested?.message === 'string' && nested.message) ||
      (typeof rec.message === 'string' && rec.message) ||
      '';
    const cleanMsg = msg.replace(/\s+/g, ' ').trim().slice(0, 220);
    if (status && cleanMsg) return `[HTTP ${String(status)}] ${cleanMsg}`;
    if (cleanMsg) return cleanMsg;
    try {
      return JSON.stringify(err).replace(/\s+/g, ' ').slice(0, 260);
    } catch {
      return String(err).replace(/\s+/g, ' ').slice(0, 260);
    }
  }
  return String(err).replace(/\s+/g, ' ').slice(0, 260);
}

function isRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as Record<string, unknown>;
  const nested =
    rec.error && typeof rec.error === 'object'
      ? (rec.error as Record<string, unknown>)
      : null;
  if (rec.status === 429 || rec.statusCode === 429 || nested?.code === 429) return true;
  const summary = formatSingleLineError(err);
  return /429|RESOURCE_EXHAUSTED|rate_limit|quota/i.test(summary);
}

function isRetryableModelError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as Record<string, unknown>;
  const nested =
    rec.error && typeof rec.error === 'object'
      ? (rec.error as Record<string, unknown>)
      : null;
  const code = Number(rec.status ?? rec.statusCode ?? nested?.code ?? 0);
  if ([404, 500, 502, 503, 504].includes(code)) return true;
  const summary = formatSingleLineError(err);
  return /404|NOT_FOUND|500|502|503|504|UNAVAILABLE|OVERLOADED|INTERNAL/i.test(summary);
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function extractRetryDelaySeconds(err: unknown): number {
  const msg = formatSingleLineError(err);
  const match = /retry in\s+(\d+(?:\.\d+)?)s/i.exec(msg) || /retryDelay["':\s]+(\d+)s/i.exec(msg);
  if (match) {
    const parsed = Math.ceil(Number(match[1]));
    if (Number.isFinite(parsed) && parsed > 0) return Math.min(90, parsed);
  }
  return 45;
}

class QuotaExceededError extends Error {
  retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super(`Limite temporário da API atingido. Aguarde ${retryAfterSeconds}s e tente novamente.`);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const GEMINI_VISION_MODELS = ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'] as const;

async function generateVisionJson(
  ai: GoogleGenAI,
  contents: { parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> },
  responseSchema: Record<string, unknown>
): Promise<string> {
  let lastRateLimitErr: unknown = null;
  let lastRetryableErr: unknown = null;

  for (const model of GEMINI_VISION_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
      return stripJsonCodeFences(response.text ?? '{}');
    } catch (err) {
      if (isRateLimitError(err)) {
        lastRateLimitErr = err;
        continue;
      }
      if (isRetryableModelError(err)) {
        lastRetryableErr = err;
        continue;
      }
      throw err;
    }
  }

  if (lastRateLimitErr) {
    throw new QuotaExceededError(extractRetryDelaySeconds(lastRateLimitErr));
  }
  throw lastRetryableErr ?? new Error('Nenhum modelo de visão disponível no momento.');
}

function sanitizeCorners(raw: unknown): PlateCorners | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const keys = ['tlX', 'tlY', 'trX', 'trY', 'brX', 'brY', 'blX', 'blY'] as const;
  for (const k of keys) {
    if (typeof r[k] !== 'number' && typeof r[k] !== 'string') return undefined;
    const n = Number(r[k]);
    if (!Number.isFinite(n)) return undefined;
  }
  const corners: PlateCorners = {
    tlX: clampCoord(r.tlX),
    tlY: clampCoord(r.tlY),
    trX: clampCoord(r.trX),
    trY: clampCoord(r.trY),
    brX: clampCoord(r.brX),
    brY: clampCoord(r.brY),
    blX: clampCoord(r.blX),
    blY: clampCoord(r.blY),
  };
  const widthTop = Math.hypot(corners.trX - corners.tlX, corners.trY - corners.tlY);
  const heightLeft = Math.hypot(corners.blX - corners.tlX, corners.blY - corners.tlY);
  if (widthTop < 8 || heightLeft < 5) return undefined;
  // Ensure clockwise orientation in screen space (y-down): (tr - tl) x (bl - tl) > 0
  const cross =
    (corners.trX - corners.tlX) * (corners.blY - corners.tlY) -
    (corners.trY - corners.tlY) * (corners.blX - corners.tlX);
  if (cross <= 0) return undefined;
  return corners;
}

function sanitizeDetectedRegions(rawList: unknown): DetectedRegion[] {
  const regions: DetectedRegion[] = [];
  if (!Array.isArray(rawList)) return regions;
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const corners = sanitizeCorners(record.corners);
    let ymin = clampCoord(record.ymin);
    let xmin = clampCoord(record.xmin);
    let ymax = clampCoord(record.ymax);
    let xmax = clampCoord(record.xmax);
    if (corners) {
      xmin = Math.min(corners.tlX, corners.blX, xmin || corners.tlX);
      xmax = Math.max(corners.trX, corners.brX, xmax || corners.trX);
      ymin = Math.min(corners.tlY, corners.trY, ymin || corners.tlY);
      ymax = Math.max(corners.blY, corners.brY, ymax || corners.blY);
    }
    if (ymax <= ymin + 4 || xmax <= xmin + 4) continue;
    const regionType = record.type === 'plate' ? 'plate' : 'contact';
    const label =
      typeof record.label === 'string' && record.label.trim()
        ? record.label.trim().slice(0, 80)
        : regionType === 'plate'
          ? 'Placa do veículo'
          : 'Contato externo';
    const isMainVehicle =
      typeof record.isMainVehicle === 'boolean' ? record.isMainVehicle : true;
    regions.push({
      type: regionType,
      ymin,
      xmin,
      ymax,
      xmax,
      label,
      ...(regionType === 'plate' ? { isMainVehicle } : {}),
      ...(regionType === 'plate' && corners ? { corners } : {}),
    });
  }
  return regions;
}

const REGION_CORNERS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    tlX: { type: Type.INTEGER },
    tlY: { type: Type.INTEGER },
    trX: { type: Type.INTEGER },
    trY: { type: Type.INTEGER },
    brX: { type: Type.INTEGER },
    brY: { type: Type.INTEGER },
    blX: { type: Type.INTEGER },
    blY: { type: Type.INTEGER },
  },
  required: ['tlX', 'tlY', 'trX', 'trY', 'brX', 'brY', 'blX', 'blY'],
};

const REGION_ITEM_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    type: { type: Type.STRING, enum: ['plate', 'contact'] },
    ymin: { type: Type.INTEGER },
    xmin: { type: Type.INTEGER },
    ymax: { type: Type.INTEGER },
    xmax: { type: Type.INTEGER },
    label: { type: Type.STRING },
    isMainVehicle: { type: Type.BOOLEAN },
    corners: REGION_CORNERS_SCHEMA,
  },
  required: ['type', 'ymin', 'xmin', 'ymax', 'xmax', 'label', 'isMainVehicle', 'corners'],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.post('/api/protect-photo', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body ?? {};

      if (
        typeof imageBase64 !== 'string' ||
        imageBase64.length < 100 ||
        imageBase64.length > MAX_BASE64_LENGTH
      ) {
        return res.status(400).json({ error: 'Imagem inválida ou muito grande.' });
      }

      const normalizedMime =
        typeof mimeType === 'string' && ALLOWED_MIME_TYPES.has(mimeType)
          ? mimeType
          : 'image/jpeg';

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Serviço de análise automática de imagens não configurado no servidor.',
        });
      }

      const prompt = `Return tight coordinates (0 to 1000 normalized) for sensitive items in this Brazilian vehicle photo:
1. type="plate":
   - Set isMainVehicle=true ONLY for the main vehicle being advertised; set isMainVehicle=false for any background parked cars.
   - ALWAYS trace exact 3D perspective corners (tlX, tlY, trX, trY, brX, brY, blX, blY) of the physical license plate mounted on the bumper/trunk recess:
     * Top edge (tl -> tr) and bottom edge (bl -> br) MUST tilt parallel to the car's bumper/grille/trunk edge in 3D perspective (never keep tlY==trY when the car is photographed at an angle!).
     * Left (tl -> bl) and right (tr -> br) edges stay nearly vertical.
     * Brazilian car plate shape is ALWAYS a wide low rectangle (~2.3x to 3x wider than tall), NEVER a square!
     * IMPORTANT: If the plate already has an oversized square blur patch over it, DO NOT trace the blur square — place the tight rectangular plate inside the actual bumper/trunk license plate slot (never overlapping headlights, tail lights, or upper grille).
   - IMPORTANT: If the plate currently has an old dark cover reading "Daniel" or a phone number (e.g. "66 99680 9480"), DO mark it as type="plate" with isMainVehicle=true and exact 3D corners so it gets replaced with "@USADOFACILPSO".
   - EXCEPTION: Do NOT mark a dark plate cover that ALREADY clearly reads "@USADOFACILPSO".
2. type="contact": ANY external phone/WhatsApp number, dealership banner/phone, "VENDE-SE" sign, email, URL, or @handle (ignore any dark plate cover that reads "@USADOFACILPSO" or "USADO FÁCIL").
Exclude odometer/km numbers and factory car badges. Return empty array if none.`;

      const rawText = await generateVisionJson(
        ai,
        {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: imageBase64,
              },
            },
            { text: prompt },
          ],
        },
        {
          type: Type.OBJECT,
          properties: {
            regions: {
              type: Type.ARRAY,
              items: REGION_ITEM_SCHEMA,
            },
          },
          required: ['regions'],
        }
      );

      let parsed: { regions?: unknown[] } = { regions: [] };
      try {
        parsed = JSON.parse(rawText) as { regions?: unknown[] };
      } catch {
        parsed = { regions: [] };
      }

      return res.json({ regions: sanitizeDetectedRegions(parsed.regions) });
    } catch (error) {
      if (error instanceof QuotaExceededError) {
        return res.status(429).json({
          error: error.message,
          retryAfterSeconds: error.retryAfterSeconds,
        });
      }
      console.warn('Error in /api/protect-photo:', formatSingleLineError(error));
      return res.status(500).json({
        error: 'Não foi possível analisar a foto automaticamente neste momento.',
      });
    }
  });

  app.post('/api/protect-photos-batch', async (req, res) => {
    try {
      const { images } = req.body ?? {};
      if (!Array.isArray(images) || images.length === 0 || images.length > 6) {
        return res.status(400).json({ error: 'Envie entre 1 e 6 imagens por lote.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Serviço de análise automática de imagens não configurado no servidor.',
        });
      }

      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
      const validIndices: number[] = [];

      images.forEach((img, rawIdx) => {
        if (
          !img ||
          typeof img.base64 !== 'string' ||
          img.base64.length < 100 ||
          img.base64.length > MAX_BASE64_LENGTH
        ) {
          return;
        }
        const normalizedMime =
          typeof img.mimeType === 'string' && ALLOWED_MIME_TYPES.has(img.mimeType)
            ? img.mimeType
            : 'image/jpeg';
        parts.push({ inlineData: { mimeType: normalizedMime, data: img.base64 } });
        validIndices.push(rawIdx);
      });

      if (validIndices.length === 0) {
        return res.json({ results: images.map(() => []) });
      }

      parts.push({
        text: `Analyze these ${validIndices.length} Brazilian vehicle photos (indexed 0 to ${validIndices.length - 1} in the exact order shown above).
For EACH photo index that contains a license plate or external contact, return tight coordinates (0 to 1000 normalized):
1. type="plate":
   - Set isMainVehicle=true ONLY for the main advertised vehicle; set isMainVehicle=false for any background parked cars.
   - ALWAYS trace exact 3D perspective corners (tlX, tlY, trX, trY, brX, brY, blX, blY) of the physical license plate mounted on the bumper/trunk recess:
     * Top edge (tl -> tr) and bottom edge (bl -> br) MUST tilt parallel to the car's bumper/grille/trunk edge in 3D perspective (never return flat horizontal corners when the car is photographed at an angle!).
     * Left (tl -> bl) and right (tr -> br) edges stay nearly vertical.
     * Brazilian car plate shape is ALWAYS a wide low rectangle (~2.3x to 3x wider than tall), NEVER a square!
     * IMPORTANT: If the plate already has an oversized square blur patch over it, DO NOT trace the blur square — place the tight rectangular plate inside the actual bumper/trunk license plate slot (never overlapping headlights, tail lights, or upper grille).
   - IMPORTANT: If the plate currently has an old dark cover reading "Daniel" or a phone number (e.g. "66 99680 9480"), DO mark it as type="plate" with isMainVehicle=true and exact 3D corners so it gets replaced with "@USADOFACILPSO".
   - EXCEPTION: Do NOT mark a dark plate cover that ALREADY clearly reads "@USADOFACILPSO".
2. type="contact": ANY external phone/WhatsApp number, dealership banner/phone, "VENDE-SE" sign, email, URL, or @handle (ignore any dark plate cover that reads "@USADOFACILPSO" or "USADO FÁCIL").
Exclude odometer/km numbers, interior photos without plates, and factory car badges.`,
      });

      const rawText = await generateVisionJson(
        ai,
        { parts },
        {
          type: Type.OBJECT,
          properties: {
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  imageIndex: { type: Type.INTEGER },
                  regions: {
                    type: Type.ARRAY,
                    items: REGION_ITEM_SCHEMA,
                  },
                },
                required: ['imageIndex', 'regions'],
              },
            },
          },
          required: ['items'],
        }
      );

      const results: DetectedRegion[][] = images.map(() => []);
      try {
        const parsed = JSON.parse(rawText) as {
          items?: Array<{ imageIndex?: unknown; regions?: unknown }>;
        };
        if (Array.isArray(parsed.items)) {
          for (const entry of parsed.items) {
            const idx = typeof entry.imageIndex === 'number' ? entry.imageIndex : Number(entry.imageIndex);
            if (!Number.isInteger(idx) || idx < 0 || idx >= validIndices.length) continue;
            const targetIdx = validIndices[idx];
            results[targetIdx] = sanitizeDetectedRegions(entry.regions);
          }
        }
      } catch {
        // Return empty fallback arrays if JSON parse fails
      }

      return res.json({ results });
    } catch (error) {
      if (error instanceof QuotaExceededError) {
        return res.status(429).json({
          error: error.message,
          retryAfterSeconds: error.retryAfterSeconds,
        });
      }
      console.warn('Error in /api/protect-photos-batch:', formatSingleLineError(error));
      return res.status(500).json({
        error: 'Não foi possível analisar as fotos automaticamente neste momento.',
      });
    }
  });

  app.post('/api/quick-describe-vehicle', async (req, res) => {
    try {
      const { images, hint } = req.body ?? {};
      if (!Array.isArray(images) || images.length === 0 || images.length > 5) {
        return res.status(400).json({ error: 'Envie de 1 a 5 fotos para preencher a ficha.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Serviço automático não configurado no servidor.',
        });
      }

      const parts: Array<{ inlineData: { mimeType: string; data: string } } | { text: string }> = [];
      for (const img of images) {
        if (!img || typeof img.base64 !== 'string' || img.base64.length < 100) continue;
        const mime =
          typeof img.mimeType === 'string' && ALLOWED_MIME_TYPES.has(img.mimeType)
            ? img.mimeType
            : 'image/jpeg';
        parts.push({ inlineData: { mimeType: mime, data: img.base64 } });
      }

      if (parts.length === 0) {
        return res.status(400).json({ error: 'Nenhuma imagem válida enviada.' });
      }

      const hintText = typeof hint === 'string' && hint.trim() ? `\nObservação do vendedor: ${hint.trim().slice(0, 300)}` : '';
      parts.push({
        text: `Analise estas fotos de um veículo brasileiro à venda e extraia a ficha técnica objetiva em português do Brasil.${hintText}
Regras obrigatórias:
- Seja 100% factual com base apenas no que aparece nas fotos (ou na observação).
- NÃO use palavras subjetivas ou exageradas como "conservado", "impecável", "zerado", "extra" ou "novíssimo".
- Para highlights, retorne 3 a 4 frases curtas e diretas descrevendo motorização/câmbio, equipamentos visíveis (ar, multimídia, bancos, câmera, rodas, etc.) e detalhes externos.
- Se o hodômetro aparecer, coloque o número exato em mileage (inteiro); caso contrário 0.
- Se a placa aparecer legível, coloque em licensePlate sem espaços (ex: ABC1D23); caso contrário "".
- transmission deve ser exatamente "Automático", "CVT" ou "Manual".
- fuel deve ser exatamente "Flex", "Gasolina", "Híbrido" ou "Diesel".
- bodyType deve ser exatamente "SUV", "Sedan", "Hatch", "Picape", "Caminhão" ou "Moto".`,
      });

      const rawText = await generateVisionJson(
        ai,
        { parts },
        {
          type: Type.OBJECT,
          properties: {
            brand: { type: Type.STRING },
            model: { type: Type.STRING },
            version: { type: Type.STRING },
            year: { type: Type.INTEGER },
            mileage: { type: Type.INTEGER },
            transmission: { type: Type.STRING },
            fuel: { type: Type.STRING },
            color: { type: Type.STRING },
            bodyType: { type: Type.STRING },
            licensePlate: { type: Type.STRING },
            highlights: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: [
            'brand',
            'model',
            'version',
            'year',
            'mileage',
            'transmission',
            'fuel',
            'color',
            'bodyType',
            'licensePlate',
            'highlights',
          ],
        }
      );

      const parsed = JSON.parse(stripJsonCodeFences(rawText)) as Record<string, unknown>;
      return res.json(parsed);
    } catch (error) {
      if (error instanceof QuotaExceededError) {
        return res.status(429).json({
          error: error.message,
          retryAfterSeconds: error.retryAfterSeconds,
        });
      }
      console.warn('Error in /api/quick-describe-vehicle:', formatSingleLineError(error));
      return res.status(500).json({
        error: 'Não foi possível ler os dados das fotos agora. Preencha manualmente.',
      });
    }
  });

  app.post('/api/catalog/select-photos', async (req, res) => {
    try {
      const { photos, isMoto } = req.body ?? {};
      if (!Array.isArray(photos) || photos.length === 0 || photos.length > 15) {
        return res
          .status(400)
          .json({ error: 'Envie entre 1 e 15 miniaturas de fotos para identificação visual.' });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({
          error: 'Serviço de análise visual não configurado no servidor.',
        });
      }

      type InputBlock =
        | { type: 'image'; mime_type: string; data: string }
        | { type: 'text'; text: string };

      const inputBlocks: InputBlock[] = [];
      const validIndices: number[] = [];

      for (let i = 0; i < photos.length; i++) {
        const item = photos[i] as { index?: unknown; base64?: unknown; mimeType?: unknown } | null;
        if (!item || typeof item.base64 !== 'string') continue;
        const cleanBase64 = item.base64.trim();
        if (cleanBase64.length < 100 || cleanBase64.length > 650_000) continue;
        const mime =
          typeof item.mimeType === 'string' && ALLOWED_MIME_TYPES.has(item.mimeType)
            ? item.mimeType
            : 'image/jpeg';
        const idx = typeof item.index === 'number' && Number.isInteger(item.index) ? item.index : i;
        validIndices.push(idx);
        inputBlocks.push({ type: 'text', text: `Foto índice ${idx}:` });
        inputBlocks.push({ type: 'image', mime_type: mime, data: cleanBase64 });
      }

      if (validIndices.length === 0) {
        return res.status(400).json({ error: 'Nenhuma imagem válida enviada.' });
      }

      const vehicleWord = isMoto ? 'moto' : 'carro';
      const dashboardRule = isMoto
        ? '- dashboardIndex: índice da foto do painel/guidão da moto (ou -1 se não houver foto do painel).'
        : `- dashboardIndex: índice da foto do PAINEL INTEIRO do carro visto de dentro olhando para a frente — mostrando claramente o volante, o painel completo de ponta a ponta, o console central/multimídia e o câmbio.
- REGRA CRÍTICA PARA dashboardIndex: NÃO escolha foto focada em bancos dianteiros ou bancos traseiros, NÃO escolha foto de porta/porta-malas/motor, e NÃO escolha foto fechada/close só do hodômetro/velocímetro (quilometragem) se existir uma foto aberta mostrando o painel inteiro + volante + multimídia/console! Só use close do velocímetro se não existir nenhuma foto do painel inteiro. Retorne -1 se nenhuma foto for de painel.`;

      inputBlocks.push({
        type: 'text',
        text: `Analise VISUALMENTE cada imagem acima deste ${vehicleWord} à venda (ignore completamente qualquer ordem das fotos) e escolha os 3 melhores índices para o catálogo em PDF:
- exterior1Index: índice da melhor foto EXTERNA (de fora do ${vehicleWord}, mostrando a carroceria inteira, de preferência frente 3/4 diagonal). NUNCA escolha foto interna, banco, painel, motor ou porta-malas.
- exterior2Index: índice de uma SEGUNDA foto EXTERNA (de fora do ${vehicleWord}) tirada de um ÂNGULO DIFERENTE de exterior1Index (de preferência traseira 3/4 diagonal ou outro lado da carroceria). Deve ser diferente de exterior1Index. NUNCA escolha foto interna, banco, painel ou hodômetro. Retorne -1 se só houver 1 foto externa.
${dashboardRule}
Retorne APENAS o JSON com os índices exatos entre: [${validIndices.join(', ')}] (ou -1 quando não existir).`,
      });

      const schema = {
        type: 'object',
        properties: {
          exterior1Index: {
            type: 'integer',
            description: 'Index of the best main exterior photo, or -1 if none.',
          },
          exterior2Index: {
            type: 'integer',
            description: 'Index of a second exterior photo from a different angle, or -1 if none.',
          },
          dashboardIndex: {
            type: 'integer',
            description:
              'Index of the full dashboard photo (steering wheel + full dashboard + console), avoiding seats and close-up odometer, or -1 if none.',
          },
        },
        required: ['exterior1Index', 'exterior2Index', 'dashboardIndex'],
      };

      let rawText = '';
      let lastRateLimitErr: unknown = null;
      let lastRetryableErr: unknown = null;

      for (const model of GEMINI_VISION_MODELS) {
        try {
          const interaction = await ai.interactions.create({
            model,
            input: inputBlocks,
            store: false,
            ...(model === 'gemini-4-hydrogen'
              ? { generation_config: { thinking_level: 'low' as const } }
              : {}),
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema,
            },
          });
          rawText = stripJsonCodeFences(interaction.output_text || '');
          if (rawText) break;
        } catch (err) {
          if (isRateLimitError(err)) {
            lastRateLimitErr = err;
            continue;
          }
          if (isRetryableModelError(err)) {
            lastRetryableErr = err;
            continue;
          }
          throw err;
        }
      }

      if (!rawText) {
        if (lastRateLimitErr) {
          throw new QuotaExceededError(extractRetryDelaySeconds(lastRateLimitErr));
        }
        if (lastRetryableErr) {
          throw lastRetryableErr;
        }
        return res.status(502).json({ error: 'Resposta vazia da análise visual das fotos.' });
      }

      const parsed = JSON.parse(rawText) as {
        exterior1Index?: unknown;
        exterior2Index?: unknown;
        dashboardIndex?: unknown;
      };

      const validSet = new Set(validIndices);
      const sanitizeIndex = (val: unknown): number => {
        const n = typeof val === 'number' ? Math.trunc(val) : Number(val);
        return Number.isInteger(n) && validSet.has(n) ? n : -1;
      };

      const exterior1Index = sanitizeIndex(parsed.exterior1Index);
      let exterior2Index = sanitizeIndex(parsed.exterior2Index);
      let dashboardIndex = sanitizeIndex(parsed.dashboardIndex);

      if (exterior2Index === exterior1Index) exterior2Index = -1;
      if (dashboardIndex === exterior1Index || dashboardIndex === exterior2Index) {
        dashboardIndex = -1;
      }

      return res.json({
        exterior1Index,
        exterior2Index,
        dashboardIndex,
      });
    } catch (error) {
      if (error instanceof QuotaExceededError) {
        return res.status(429).json({
          error: error.message,
          retryAfterSeconds: error.retryAfterSeconds,
        });
      }
      if (isRateLimitError(error)) {
        const retryAfter = extractRetryDelaySeconds(error);
        return res.status(429).json({
          error: `Limite temporário da API atingido. Aguarde ${retryAfter}s e tente novamente.`,
          retryAfterSeconds: retryAfter,
        });
      }
      console.warn('Error in /api/catalog/select-photos:', formatSingleLineError(error));
      return res.status(500).json({
        error: 'Não foi possível analisar as imagens do veículo agora.',
      });
    }
  });

  app.get('/api/broker/auth-status', (_req, res) => {
    const envPin = process.env.BROKER_PANEL_PIN?.trim() || '';
    return res.json({
      pinConfigured: envPin.length >= 4 || claimedPinRecord !== null,
      usesEnvPin: envPin.length >= 4,
    });
  });

  app.post('/api/broker/session', (req, res) => {
    const ip = getClientIp(req);
    if (!checkAuthRateLimit(ip)) {
      return res.status(429).json({
        error: 'Muitas tentativas incorretas. Aguarde alguns minutos e tente novamente.',
      });
    }

    const rawPin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
    if (!/^\d{4,8}$/.test(rawPin)) {
      return res.status(400).json({ error: 'Informe um PIN numérico de 4 a 8 dígitos.' });
    }

    const envPin = process.env.BROKER_PANEL_PIN?.trim() || '';
    if (envPin.length >= 4) {
      if (!timingSafeCompare(rawPin, envPin)) {
        recordAuthFailure(ip);
        return res.status(401).json({ error: 'PIN incorreto. Tente novamente.' });
      }
      clearAuthFailures(ip);
      const token = issueBrokerSession();
      return res.json({ token, claimed: false });
    }

    if (!claimedPinRecord) {
      const salt = crypto.randomBytes(16).toString('hex');
      const hashHex = hashPin(rawPin, salt);
      claimedPinRecord = { salt, hashHex };
      clearAuthFailures(ip);
      const token = issueBrokerSession();
      return res.json({ token, claimed: true });
    }

    const candidateHash = hashPin(rawPin, claimedPinRecord.salt);
    if (!timingSafeCompare(candidateHash, claimedPinRecord.hashHex)) {
      recordAuthFailure(ip);
      return res.status(401).json({ error: 'PIN incorreto. Tente novamente.' });
    }

    clearAuthFailures(ip);
    const token = issueBrokerSession();
    return res.json({ token, claimed: false });
  });

  app.post('/api/broker/logout', (req, res) => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      brokerSessions.delete(authHeader.slice(7).trim());
    }
    return res.json({ ok: true });
  });

  // Temporary public JPEG endpoint fetched by Meta's Instagram Graph API servers during publishing
  app.get('/api/instagram/media/:mediaFile', (req, res) => {
    const match = /^([a-f0-9]{32})\.jpg$/.exec(req.params.mediaFile || '');
    if (!match) {
      return res.status(404).send('Not found');
    }
    const id = match[1];
    const entry = tempMediaStore.get(id);
    if (!entry || entry.expiresAt <= Date.now()) {
      tempMediaStore.delete(id);
      return res.status(404).send('Expired');
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(entry.buffer);
  });

  app.get('/api/instagram/status', async (_req, res) => {
    const { accessToken, accountId, missing } = getMetaInstagramConfig();
    if (!accessToken || !accountId) {
      return res.json({
        configured: false,
        missingEnvVars: missing,
      });
    }

    const now = Date.now();
    if (
      cachedIgProfile &&
      cachedIgProfile.accountId === accountId &&
      cachedIgProfile.expiresAt > now
    ) {
      return res.json({
        configured: true,
        username: cachedIgProfile.username,
        name: cachedIgProfile.name,
        missingEnvVars: [],
      });
    }

    try {
      const profile = await metaGraphRequest<{ username?: string; name?: string }>(
        `/${accountId}`,
        {
          method: 'GET',
          params: { fields: 'username,name' },
          accessToken,
        }
      );
      cachedIgProfile = {
        accountId,
        username: profile.username,
        name: profile.name,
        expiresAt: now + 5 * 60 * 1000,
      };
      return res.json({
        configured: true,
        username: profile.username,
        name: profile.name,
        missingEnvVars: [],
      });
    } catch {
      return res.json({
        configured: true,
        tokenWarning:
          'As chaves da Meta estão configuradas, mas o token pode estar expirado ou sem permissão de leitura.',
        missingEnvVars: [],
      });
    }
  });

  app.post('/api/instagram/publish', async (req, res) => {
    if (!verifyBrokerSession(req)) {
      return res.status(401).json({
        error: 'Sessão do consultor necessária. Confirme seu PIN no painel para publicar no Instagram.',
      });
    }

    const { accessToken, accountId } = getMetaInstagramConfig();
    if (!accessToken || !accountId) {
      return res.status(503).json({
        error:
          'Integração com a API da Meta ainda não configurada. Adicione META_INSTAGRAM_ACCESS_TOKEN e META_INSTAGRAM_ACCOUNT_ID em Settings → Secrets.',
      });
    }

    const publicBaseUrl = resolvePublicBaseUrl(req);
    if (!publicBaseUrl) {
      return res.status(400).json({
        error:
          'O Instagram precisa acessar as imagens por um endereço público HTTPS. Abra o app pelo link publicado (Shared/Publish) para publicar automaticamente.',
      });
    }

    const { images, caption, postType } = req.body ?? {};
    const isStoryPublish = postType === 'story';
    if (!Array.isArray(images) || images.length === 0 || images.length > MAX_IG_IMAGES) {
      return res.status(400).json({
        error: `Envie entre 1 e ${MAX_IG_IMAGES} imagens JPEG para publicar no Instagram.`,
      });
    }

    const cleanCaption =
      typeof caption === 'string' ? caption.trim().slice(0, 2200) : '';

    const parsedBuffers: Buffer[] = [];
    for (const item of images) {
      if (typeof item !== 'string') {
        return res.status(400).json({ error: 'Formato de imagem inválido.' });
      }
      const buf = parseJpegBase64(item);
      if (!buf) {
        return res.status(400).json({
          error: 'Uma das imagens não é um JPEG válido ou excede 4,5 MB.',
        });
      }
      parsedBuffers.push(buf);
    }

    pruneTempMedia();
    const mediaIds: string[] = [];
    const imageUrls: string[] = [];
    const expiresAt = Date.now() + TEMP_MEDIA_TTL_MS;

    for (const buf of parsedBuffers) {
      const id = crypto.randomBytes(16).toString('hex');
      tempMediaStore.set(id, { buffer: buf, expiresAt });
      mediaIds.push(id);
      imageUrls.push(`${publicBaseUrl}/api/instagram/media/${id}.jpg`);
    }

    try {
      let lastPublishedId = '';

      if (isStoryPublish) {
        for (const storyUrl of imageUrls) {
          const storyContainer = await metaGraphRequest<{ id?: string }>(`/${accountId}/media`, {
            method: 'POST',
            params: {
              media_type: 'STORIES',
              image_url: storyUrl,
            },
            accessToken,
          });
          if (!storyContainer.id) {
            throw new Error('A Meta não retornou o ID do Story.');
          }
          await waitForContainerReady(storyContainer.id, accessToken);
          const publishedStory = await metaGraphRequest<{ id?: string }>(
            `/${accountId}/media_publish`,
            {
              method: 'POST',
              params: { creation_id: storyContainer.id },
              accessToken,
            }
          );
          if (!publishedStory.id) {
            throw new Error('A publicação do Story não retornou confirmação do Instagram.');
          }
          lastPublishedId = publishedStory.id;
        }
      } else {
        let creationId: string;

        if (imageUrls.length === 1) {
          const created = await metaGraphRequest<{ id?: string }>(`/${accountId}/media`, {
            method: 'POST',
            params: {
              image_url: imageUrls[0],
              caption: cleanCaption,
            },
            accessToken,
          });
          if (!created.id) {
            throw new Error('A Meta não retornou o ID da mídia.');
          }
          creationId = created.id;
          await waitForContainerReady(creationId, accessToken);
        } else {
          const childIds: string[] = [];
          for (const url of imageUrls) {
            const child = await metaGraphRequest<{ id?: string }>(`/${accountId}/media`, {
              method: 'POST',
              params: {
                image_url: url,
                is_carousel_item: 'true',
              },
              accessToken,
            });
            if (!child.id) {
              throw new Error('Falha ao criar um dos itens do carrossel na Meta.');
            }
            childIds.push(child.id);
          }

          for (const childId of childIds) {
            await waitForContainerReady(childId, accessToken);
          }

          const carousel = await metaGraphRequest<{ id?: string }>(`/${accountId}/media`, {
            method: 'POST',
            params: {
              media_type: 'CAROUSEL',
              children: childIds.join(','),
              caption: cleanCaption,
            },
            accessToken,
          });
          if (!carousel.id) {
            throw new Error('Falha ao montar o carrossel na API do Instagram.');
          }
          creationId = carousel.id;
          await waitForContainerReady(creationId, accessToken);
        }

        const published = await metaGraphRequest<{ id?: string }>(
          `/${accountId}/media_publish`,
          {
            method: 'POST',
            params: { creation_id: creationId },
            accessToken,
          }
        );

        if (!published.id) {
          throw new Error('A publicação não retornou confirmação do Instagram.');
        }
        lastPublishedId = published.id;
      }

      let safePermalink: string | null = null;
      if (!isStoryPublish && lastPublishedId) {
        try {
          const details = await metaGraphRequest<{ permalink?: string }>(
            `/${lastPublishedId}`,
            {
              method: 'GET',
              params: { fields: 'permalink' },
              accessToken,
            }
          );
          if (
            typeof details.permalink === 'string' &&
            /^https:\/\/(www\.)?instagram\.com\//i.test(details.permalink)
          ) {
            safePermalink = details.permalink;
          }
        } catch {
          // Optional permalink lookup
        }
      }

      return res.json({
        ok: true,
        mediaId: lastPublishedId,
        permalink: safePermalink,
        publishedCount: imageUrls.length,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erro desconhecido na API da Meta.';
      const safeMessage = message.replace(new RegExp(accessToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), '[oculto]');
      console.error('Error in /api/instagram/publish:', safeMessage);

      const lower = safeMessage.toLowerCase();
      if (lower.includes('download') || lower.includes('fetch') || lower.includes('uri') || lower.includes('2207052')) {
        return res.status(502).json({
          error:
            'O servidor da Meta não conseguiu baixar as imagens pelo link atual. Teste pelo link público publicado (Shared/Publish) do aplicativo.',
        });
      }
      if (lower.includes('expired') || lower.includes('oauthexception') || lower.includes('permission')) {
        return res.status(401).json({
          error:
            'Token da Meta expirado ou sem permissão (instagram_content_publish / pages_show_list). Gere um novo token permanente no Meta Developers e atualize nos Secrets.',
        });
      }

      return res.status(502).json({
        error: `Não foi possível publicar no Instagram: ${safeMessage}`,
      });
    } finally {
      // Keep temp images briefly in case Meta caches asynchronously, then prune naturally via TTL
      if (mediaIds.length > 0) {
        setTimeout(() => {
          for (const id of mediaIds) {
            tempMediaStore.delete(id);
          }
        }, 60_000);
      }
    }
  });

  // Official Tabela FIPE lookup (carros / motos / caminhoes) with 30-minute in-memory cache
  const FIPE_BASE = 'https://parallelum.com.br/fipe/api/v1';
  const FIPE_CACHE_TTL_MS = 30 * 60 * 1000;
  const fipeCache = new Map<string, { data: unknown; expiresAt: number }>();

  async function fetchFipeJson<T>(url: string): Promise<T> {
    const now = Date.now();
    const cached = fipeCache.get(url);
    if (cached && cached.expiresAt > now) {
      return cached.data as T;
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    try {
      const resp = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!resp.ok) {
        throw new Error(`FIPE HTTP ${resp.status}`);
      }
      const json = (await resp.json()) as T;
      if (fipeCache.size > 400) {
        const firstKey = fipeCache.keys().next().value;
        if (firstKey) fipeCache.delete(firstKey);
      }
      fipeCache.set(url, { data: json, expiresAt: now + FIPE_CACHE_TTL_MS });
      return json;
    } finally {
      clearTimeout(timeout);
    }
  }

  function normalizeFipeStr(raw: string): string {
    return raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/(\d),(\d)/g, '$1.$2')
      .replace(/[^a-z0-9.]+/g, ' ')
      .trim();
  }

  function tokenizeFipeStr(raw: string): string[] {
    return normalizeFipeStr(raw)
      .split(/\s+/)
      .filter(Boolean);
  }

  function parseFipeBrl(valorStr: string): number {
    const cleaned = valorStr
      .replace(/[^\d.,]/g, '')
      .replace(/\./g, '')
      .replace(',', '.');
    const num = Number(cleaned);
    return Number.isFinite(num) ? Math.round(num) : 0;
  }

  const BRAND_ALIAS_MAP: Record<string, string[]> = {
    vw: ['vw - volkswagen', 'volkswagen'],
    volks: ['vw - volkswagen', 'volkswagen'],
    volkswagen: ['vw - volkswagen', 'volkswagen'],
    gm: ['gm - chevrolet', 'chevrolet'],
    chevrolet: ['gm - chevrolet', 'chevrolet'],
    chevy: ['gm - chevrolet', 'chevrolet'],
    chery: ['caoa chery', 'caoa chery/chery', 'chery'],
    caoa: ['caoa chery', 'caoa chery/chery'],
    mercedes: ['mercedes-benz'],
    kia: ['kia motors'],
    land: ['land rover'],
    harley: ['harley-davidson'],
    royal: ['royal enfield'],
    citroen: ['citroen'],
    peugeot: ['peugeot'],
    renault: ['renault'],
    hyundai: ['hyundai'],
    toyota: ['toyota'],
    honda: ['honda'],
    fiat: ['fiat'],
    ford: ['ford'],
    jeep: ['jeep'],
    nissan: ['nissan'],
    mitsubishi: ['mitsubishi'],
    yamaha: ['yamaha'],
    suzuki: ['suzuki'],
    bmw: ['bmw'],
    audi: ['audi'],
    byd: ['byd'],
    gwm: ['gwm'],
    ram: ['ram'],
  };

  app.post('/api/fipe/lookup', async (req, res) => {
    try {
      const { brand, model, version, year, bodyType, fuel } = req.body ?? {};
      const rawBrand = typeof brand === 'string' ? brand.trim() : '';
      const rawModel = typeof model === 'string' ? model.trim() : '';
      const rawVersion = typeof version === 'string' ? version.trim() : '';
      const parsedYear = Number(year);
      const targetYear =
        Number.isFinite(parsedYear) && parsedYear >= 1950 && parsedYear <= 2030
          ? Math.round(parsedYear)
          : 0;

      if (!rawBrand && !rawModel) {
        return res.status(400).json({ error: 'Informe o nome/marca ou modelo do veículo.' });
      }
      if (!targetYear) {
        return res.status(400).json({ error: 'Informe um ano válido (ex.: 2020) para buscar a FIPE.' });
      }

      const fipeType =
        bodyType === 'Moto'
          ? 'motos'
          : bodyType === 'Caminhão'
            ? 'caminhoes'
            : 'carros';

      const marcas = await fetchFipeJson<Array<{ codigo: string; nome: string }>>(
        `${FIPE_BASE}/${fipeType}/marcas`
      );

      const normBrand = normalizeFipeStr(rawBrand);
      const combinedNorm = normalizeFipeStr(`${rawBrand} ${rawModel}`);

      const findBrandMatch = (
        inputNorm: string
      ): { codigo: string; nome: string; consumedTokens: string[] } | null => {
        if (!inputNorm) return null;
        const inputTokens = inputNorm.split(/\s+/).filter(Boolean);

        // 1. Exact or alias match on the brand field
        for (const m of marcas) {
          const mNorm = normalizeFipeStr(m.nome);
          if (mNorm === inputNorm) {
            return { ...m, consumedTokens: tokenizeFipeStr(m.nome) };
          }
          const aliases = BRAND_ALIAS_MAP[inputNorm];
          if (aliases && aliases.some((a) => normalizeFipeStr(a) === mNorm)) {
            return { ...m, consumedTokens: [inputNorm, ...tokenizeFipeStr(m.nome)] };
          }
        }

        // 2. Token/alias match (preferring first token matching brand)
        for (const tok of inputTokens) {
          const aliases = BRAND_ALIAS_MAP[tok];
          if (aliases) {
            const matched = marcas.find((m) =>
              aliases.some((a) => normalizeFipeStr(a) === normalizeFipeStr(m.nome))
            );
            if (matched) {
              return { ...matched, consumedTokens: [tok, ...tokenizeFipeStr(matched.nome)] };
            }
          }
          if (tok.length >= 3) {
            const matched = marcas.find((m) => {
              const mTokens = tokenizeFipeStr(m.nome);
              return mTokens.includes(tok) || normalizeFipeStr(m.nome) === tok;
            });
            if (matched) {
              return { ...matched, consumedTokens: [tok, ...tokenizeFipeStr(matched.nome)] };
            }
          }
        }

        // 3. Substring fallback
        for (const m of marcas) {
          const mNorm = normalizeFipeStr(m.nome);
          if (mNorm.length >= 3 && (inputNorm.includes(mNorm) || mNorm.includes(inputNorm))) {
            return { ...m, consumedTokens: tokenizeFipeStr(m.nome) };
          }
        }
        return null;
      };

      const matchedBrand = findBrandMatch(normBrand) || findBrandMatch(combinedNorm);
      if (!matchedBrand) {
        return res.status(404).json({
          error: `Marca "${rawBrand || rawModel}" não encontrada na Tabela FIPE (${fipeType}).`,
        });
      }

      const modelosResp = await fetchFipeJson<{
        modelos: Array<{ codigo: number; nome: string }>;
      }>(`${FIPE_BASE}/${fipeType}/marcas/${matchedBrand.codigo}/modelos`);

      const consumedSet = new Set(matchedBrand.consumedTokens);
      let modelTokens = tokenizeFipeStr(rawModel).filter((t) => !consumedSet.has(t));
      if (modelTokens.length === 0) {
        modelTokens = tokenizeFipeStr(`${rawBrand} ${rawModel}`).filter((t) => !consumedSet.has(t));
      }
      const versionTokens = tokenizeFipeStr(rawVersion).filter(
        (t) => !consumedSet.has(t) && !modelTokens.includes(t)
      );

      if (modelTokens.length === 0) {
        return res.status(400).json({
          error: 'Informe também o modelo do veículo (ex.: Gol 1.6, Corolla, CG 160).',
        });
      }

      const scoredModels = modelosResp.modelos
        .map((m) => {
          const fTokens = tokenizeFipeStr(m.nome);
          const fNorm = fTokens.join(' ');
          let matchedCount = 0;
          let score = 0;

          modelTokens.forEach((qt, idx) => {
            if (fTokens.includes(qt)) {
              matchedCount += 1;
              score += idx === 0 && fTokens[0] === qt ? 40 : 28;
            } else if (qt.length >= 2 && fTokens.some((ft) => ft.startsWith(qt) || ft.includes(qt))) {
              matchedCount += 1;
              score += idx === 0 && fTokens[0]?.startsWith(qt) ? 26 : 16;
            } else if (qt.length >= 3 && fNorm.includes(qt)) {
              matchedCount += 1;
              score += 12;
            } else {
              score -= 12;
            }
          });

          if (matchedCount === modelTokens.length) {
            score += 45;
          }

          for (const vt of versionTokens) {
            if (fTokens.includes(vt)) {
              score += 14;
            } else if (vt.length >= 2 && fTokens.some((ft) => ft.startsWith(vt))) {
              score += 7;
            }
          }

          score -= fTokens.length * 0.4;
          return { model: m, matchedCount, score };
        })
        .filter((entry) => entry.matchedCount > 0 && entry.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 6);

      if (scoredModels.length === 0) {
        return res.status(404).json({
          error: `Nenhum modelo parecido com "${rawModel}" encontrado na FIPE para ${matchedBrand.nome}.`,
        });
      }

      const fuelNorm = typeof fuel === 'string' ? normalizeFipeStr(fuel) : '';

      const yearsChecks = await Promise.allSettled(
        scoredModels.slice(0, 5).map(async (entry) => {
          const anos = await fetchFipeJson<Array<{ codigo: string; nome: string }>>(
            `${FIPE_BASE}/${fipeType}/marcas/${matchedBrand.codigo}/modelos/${entry.model.codigo}/anos`
          );
          const matchingAnos = anos.filter(
            (a) =>
              a.codigo.startsWith(`${targetYear}-`) ||
              a.nome.trim().startsWith(String(targetYear))
          );
          if (matchingAnos.length === 0) {
            return { entry, selectedAno: null as { codigo: string; nome: string } | null, anos };
          }
          let chosen = matchingAnos[0];
          if (matchingAnos.length > 1 && fuelNorm) {
            const byFuel = matchingAnos.find((a) => normalizeFipeStr(a.nome).includes(fuelNorm));
            if (byFuel) chosen = byFuel;
          }
          return { entry, selectedAno: chosen, anos };
        })
      );

      const validMatches: Array<{
        entry: (typeof scoredModels)[number];
        selectedAno: { codigo: string; nome: string };
      }> = [];
      const fallbackYears = new Set<string>();

      for (const r of yearsChecks) {
        if (r.status !== 'fulfilled') continue;
        if (r.value.selectedAno) {
          validMatches.push({
            entry: r.value.entry,
            selectedAno: r.value.selectedAno,
          });
        } else {
          for (const a of r.value.anos.slice(0, 8)) {
            const y = a.codigo.split('-')[0];
            if (y && y !== '32000') fallbackYears.add(y);
          }
        }
      }

      if (validMatches.length === 0) {
        const availableHint =
          fallbackYears.size > 0
            ? ` Anos encontrados para modelos parecidos: ${Array.from(fallbackYears).slice(0, 6).join(', ')}.`
            : '';
        return res.status(404).json({
          error: `Não encontramos "${rawModel}" ano ${targetYear} na Tabela FIPE de ${matchedBrand.nome}.${availableHint}`,
        });
      }

      const detailResults = await Promise.allSettled(
        validMatches.slice(0, 4).map(async (m) => {
          const detail = await fetchFipeJson<{
            Valor: string;
            Marca: string;
            Modelo: string;
            AnoModelo: number;
            Combustivel: string;
            CodigoFipe: string;
            MesReferencia: string;
          }>(
            `${FIPE_BASE}/${fipeType}/marcas/${matchedBrand.codigo}/modelos/${m.entry.model.codigo}/anos/${m.selectedAno.codigo}`
          );
          return {
            fipePrice: parseFipeBrl(detail.Valor),
            fipeFormatted: detail.Valor,
            fipeCode: detail.CodigoFipe,
            referenceMonth: detail.MesReferencia?.trim() || '',
            brandName: detail.Marca,
            modelName: detail.Modelo,
            modelYear: detail.AnoModelo,
            fuel: detail.Combustivel,
          };
        })
      );

      const alternatives = detailResults
        .filter(
          (
            r
          ): r is PromiseFulfilledResult<{
            fipePrice: number;
            fipeFormatted: string;
            fipeCode: string;
            referenceMonth: string;
            brandName: string;
            modelName: string;
            modelYear: number;
            fuel: string;
          }> => r.status === 'fulfilled' && r.value.fipePrice > 0
        )
        .map((r) => r.value);

      if (alternatives.length === 0) {
        return res.status(404).json({
          error: 'Não foi possível obter o valor atualizado na Tabela FIPE.',
        });
      }

      return res.json({
        match: alternatives[0],
        alternatives,
      });
    } catch (error) {
      console.warn('Error in /api/fipe/lookup:', formatSingleLineError(error));
      return res.status(502).json({
        error: 'Não foi possível consultar a Tabela FIPE agora. Tente novamente em instantes.',
      });
    }
  });

  const isProduction = process.env.NODE_ENV === 'production' || fs.existsSync(path.resolve(__dirname, 'dist'));

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build não encontrado.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
