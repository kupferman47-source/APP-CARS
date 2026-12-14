import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { Check, Loader2, RotateCcw, Shield, Sparkles, Undo2, X } from 'lucide-react';
import type { VehiclePhoto } from '../types';
import {
  detectSensitivePhotoRegions,
  drawBrandedPlateStamp,
  drawPerspectivePlateStamp,
  formatPlateWhatsapp,
  type QuadPoint,
} from '../utils/photoPrivacy';

type MaskMode = 'blur' | 'solid';

interface MaskRect {
  /** Coordinates stored as normalized ratios (0..1) of the image size */
  x: number;
  y: number;
  w: number;
  h: number;
  mode: MaskMode;
  /** Optional 4-corner perspective quad [tl, tr, br, bl] in normalized 0..1 coordinates */
  corners?: [QuadPoint, QuadPoint, QuadPoint, QuadPoint];
}

interface DragCornerState {
  rectIndex: number;
  cornerIndex: 0 | 1 | 2 | 3;
}

interface PlateMaskEditorModalProps {
  photo: VehiclePhoto;
  vehicleTitle: string;
  brokerWhatsapp?: string;
  onSave: (maskedDataUrl: string, originalDataUrl: string) => void;
  onRestoreOriginal?: () => void;
  onClose: () => void;
}

function quadToBoundingBox(corners: [QuadPoint, QuadPoint, QuadPoint, QuadPoint]) {
  const xs = corners.map((c) => c.x);
  const ys = corners.map((c) => c.y);
  const minX = Math.max(0, Math.min(...xs));
  const minY = Math.max(0, Math.min(...ys));
  const maxX = Math.min(1, Math.max(...xs));
  const maxY = Math.min(1, Math.max(...ys));
  return {
    x: minX,
    y: minY,
    w: Math.max(0.01, maxX - minX),
    h: Math.max(0.01, maxY - minY),
  };
}

function padQuadPixels(
  quad: [QuadPoint, QuadPoint, QuadPoint, QuadPoint],
  padPx = 2
): [QuadPoint, QuadPoint, QuadPoint, QuadPoint] {
  const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) / 4;
  const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) / 4;
  return quad.map((pt) => {
    const dx = pt.x - cx;
    const dy = pt.y - cy;
    const dist = Math.hypot(dx, dy) || 1;
    return { x: pt.x + (dx / dist) * padPx, y: pt.y + (dy / dist) * padPx };
  }) as [QuadPoint, QuadPoint, QuadPoint, QuadPoint];
}

export function PlateMaskEditorModal({
  photo,
  vehicleTitle,
  brokerWhatsapp,
  onSave,
  onRestoreOriginal,
  onClose,
}: PlateMaskEditorModalProps) {
  const platePhoneText = formatPlateWhatsapp(brokerWhatsapp);
  const sourceUrl = photo.originalDataUrl || photo.dataUrl;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [maskMode, setMaskMode] = useState<MaskMode>('solid');
  const [rects, setRects] = useState<MaskRect[]>([]);
  const [draftRect, setDraftRect] = useState<MaskRect | null>(null);
  const [startPoint, setStartPoint] = useState<QuadPoint | null>(null);
  const [dragCorner, setDragCorner] = useState<DragCornerState | null>(null);
  const [displaySize, setDisplaySize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [imgLoaded, setImgLoaded] = useState(false);
  const [isDetecting, setIsDetecting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const syncDisplaySize = useCallback(() => {
    const img = imgRef.current;
    if (!img) return;
    const w = Math.round(img.clientWidth);
    const h = Math.round(img.clientHeight);
    if (w > 0 && h > 0) {
      setDisplaySize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    }
  }, []);

  useEffect(() => {
    const img = imgRef.current;
    if (!img) return;
    if (img.complete && img.naturalWidth > 0) {
      setImgLoaded(true);
    }
    syncDisplaySize();
    const observer = new ResizeObserver(syncDisplaySize);
    observer.observe(img);
    return () => observer.disconnect();
  }, [syncDisplaySize, imgLoaded]);

  // Render live 3D perspective preview onto overlay canvas whenever masks or size change
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !imgLoaded || displaySize.w <= 0 || displaySize.h <= 0) return;

    if (canvas.width !== displaySize.w || canvas.height !== displaySize.h) {
      canvas.width = displaySize.w;
      canvas.height = displaySize.h;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const allMasks = draftRect ? [...rects, draftRect] : rects;
    ctx.clearRect(0, 0, displaySize.w, displaySize.h);
    if (allMasks.length === 0) return;

    ctx.drawImage(img, 0, 0, displaySize.w, displaySize.h);

    for (const r of allMasks) {
      const rx = Math.round(r.x * displaySize.w);
      const ry = Math.round(r.y * displaySize.h);
      const rw = Math.max(2, Math.round(r.w * displaySize.w));
      const rh = Math.max(2, Math.round(r.h * displaySize.h));

      if (r.mode === 'solid') {
        if (r.corners) {
          const quad: [QuadPoint, QuadPoint, QuadPoint, QuadPoint] = [
            { x: r.corners[0].x * displaySize.w, y: r.corners[0].y * displaySize.h },
            { x: r.corners[1].x * displaySize.w, y: r.corners[1].y * displaySize.h },
            { x: r.corners[2].x * displaySize.w, y: r.corners[2].y * displaySize.h },
            { x: r.corners[3].x * displaySize.w, y: r.corners[3].y * displaySize.h },
          ];
          const ok = drawPerspectivePlateStamp(
            ctx,
            padQuadPixels(quad, 1.5),
            platePhoneText,
            'Daniel'
          );
          if (!ok && rw >= 6 && rh >= 6) {
            drawBrandedPlateStamp(ctx, rx, ry, rw, rh, platePhoneText, 'Daniel');
          }
        } else if (rw >= 6 && rh >= 6) {
          drawBrandedPlateStamp(ctx, rx, ry, rw, rh, platePhoneText, 'Daniel');
        }
      } else if (rw >= 4 && rh >= 4) {
        const temp = document.createElement('canvas');
        const smallW = Math.max(4, Math.round(rw / 12));
        const smallH = Math.max(4, Math.round(rh / 12));
        temp.width = smallW;
        temp.height = smallH;
        const tctx = temp.getContext('2d');
        if (tctx) {
          tctx.drawImage(canvas, rx, ry, rw, rh, 0, 0, smallW, smallH);
          ctx.save();
          ctx.beginPath();
          ctx.rect(rx, ry, rw, rh);
          ctx.clip();
          ctx.filter = 'blur(8px)';
          ctx.imageSmoothingEnabled = true;
          ctx.drawImage(temp, 0, 0, smallW, smallH, rx - 8, ry - 8, rw + 16, rh + 16);
          ctx.filter = 'none';
          ctx.fillStyle = 'rgba(15, 23, 42, 0.24)';
          ctx.fillRect(rx, ry, rw, rh);
          ctx.restore();
        }
      }
    }
  }, [rects, draftRect, displaySize, imgLoaded, platePhoneText]);

  const getRelativePoint = (e: PointerEvent<Element>): QuadPoint => {
    const el = containerRef.current;
    if (!el) return { x: 0, y: 0 };
    const box = el.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
    return { x, y };
  };

  const handleCornerPointerDown = (
    e: PointerEvent<SVGCircleElement>,
    rectIndex: number,
    cornerIndex: 0 | 1 | 2 | 3
  ) => {
    e.stopPropagation();
    containerRef.current?.setPointerCapture(e.pointerId);
    setDragCorner({ rectIndex, cornerIndex });
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getRelativePoint(e);
    setStartPoint(pt);
    setDraftRect({ x: pt.x, y: pt.y, w: 0, h: 0, mode: maskMode });
    setErrorMsg(null);
    setStatusMsg(null);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragCorner) {
      const pt = getRelativePoint(e);
      setRects((prev) =>
        prev.map((rect, idx) => {
          if (idx !== dragCorner.rectIndex) return rect;
          const baseCorners: [QuadPoint, QuadPoint, QuadPoint, QuadPoint] = rect.corners
            ? ([...rect.corners] as [QuadPoint, QuadPoint, QuadPoint, QuadPoint])
            : [
                { x: rect.x, y: rect.y },
                { x: rect.x + rect.w, y: rect.y },
                { x: rect.x + rect.w, y: rect.y + rect.h },
                { x: rect.x, y: rect.y + rect.h },
              ];
          baseCorners[dragCorner.cornerIndex] = pt;
          return {
            ...rect,
            ...quadToBoundingBox(baseCorners),
            corners: baseCorners,
          };
        })
      );
      return;
    }

    if (!startPoint) return;
    const pt = getRelativePoint(e);
    const x = Math.min(startPoint.x, pt.x);
    const y = Math.min(startPoint.y, pt.y);
    const w = Math.abs(pt.x - startPoint.x);
    const h = Math.abs(pt.y - startPoint.y);
    const corners: [QuadPoint, QuadPoint, QuadPoint, QuadPoint] | undefined =
      maskMode === 'solid' && w > 0.015 && h > 0.015
        ? [
            { x, y },
            { x: x + w, y },
            { x: x + w, y: y + h },
            { x, y: y + h },
          ]
        : undefined;
    setDraftRect({ x, y, w, h, mode: maskMode, corners });
  };

  const handlePointerUp = () => {
    if (dragCorner) {
      setDragCorner(null);
      return;
    }
    if (draftRect && draftRect.w > 0.015 && draftRect.h > 0.015) {
      const finalizedRect: MaskRect =
        draftRect.mode === 'solid' && !draftRect.corners
          ? {
              ...draftRect,
              corners: [
                { x: draftRect.x, y: draftRect.y },
                { x: draftRect.x + draftRect.w, y: draftRect.y },
                { x: draftRect.x + draftRect.w, y: draftRect.y + draftRect.h },
                { x: draftRect.x, y: draftRect.y + draftRect.h },
              ],
            }
          : draftRect;
      setRects((prev) => [...prev, finalizedRect]);
    }
    setStartPoint(null);
    setDraftRect(null);
  };

  const handleAutoDetect = async () => {
    setIsDetecting(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const { regions, error } = await detectSensitivePhotoRegions(sourceUrl);
      if (error) {
        setErrorMsg(error);
        return;
      }
      if (regions.length === 0) {
        setStatusMsg('Nenhuma placa ou número de telefone encontrado nesta foto.');
        return;
      }
      const detectedRects: MaskRect[] = regions.map((r) => {
        const isMainPlate = r.type === 'plate' && r.isMainVehicle !== false;
        if (isMainPlate && r.corners) {
          const corners: [QuadPoint, QuadPoint, QuadPoint, QuadPoint] = [
            { x: Math.min(1, Math.max(0, r.corners.tlX / 1000)), y: Math.min(1, Math.max(0, r.corners.tlY / 1000)) },
            { x: Math.min(1, Math.max(0, r.corners.trX / 1000)), y: Math.min(1, Math.max(0, r.corners.trY / 1000)) },
            { x: Math.min(1, Math.max(0, r.corners.brX / 1000)), y: Math.min(1, Math.max(0, r.corners.brY / 1000)) },
            { x: Math.min(1, Math.max(0, r.corners.blX / 1000)), y: Math.min(1, Math.max(0, r.corners.blY / 1000)) },
          ];
          return {
            ...quadToBoundingBox(corners),
            mode: 'solid',
            corners,
          };
        }

        const x = Math.max(0, r.xmin / 1000);
        const y = Math.max(0, r.ymin / 1000);
        const w = Math.min(1 - x, Math.max(0.01, (r.xmax - r.xmin) / 1000));
        const h = Math.min(1 - y, Math.max(0.01, (r.ymax - r.ymin) / 1000));
        return {
          x,
          y,
          w,
          h,
          mode: isMainPlate ? 'solid' : 'blur',
          corners: isMainPlate
            ? [
                { x, y },
                { x: x + w, y },
                { x: x + w, y: y + h },
                { x, y: y + h },
              ]
            : undefined,
        };
      });
      setRects((prev) => [...prev, ...detectedRects]);
      setStatusMsg(
        `${detectedRects.length} área(s) marcada(s). Arraste os 4 cantos brancos se quiser ajustar o ângulo da placa.`
      );
    } finally {
      setIsDetecting(false);
    }
  };

  const handleSave = () => {
    const img = imgRef.current;
    if (!img || !img.naturalWidth || !img.naturalHeight) {
      setErrorMsg('Aguarde a foto carregar para salvar.');
      return;
    }
    if (rects.length === 0) {
      setErrorMsg('Use a detecção automática ou arraste o dedo/mouse sobre a placa ou telefone antes de salvar.');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);

    try {
      const maxDim = 1440;
      let width = img.naturalWidth;
      let height = img.naturalHeight;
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
        throw new Error('Canvas indisponível');
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);

      rects.forEach((r) => {
        const rx = Math.round(r.x * width);
        const ry = Math.round(r.y * height);
        const rw = Math.max(4, Math.round(r.w * width));
        const rh = Math.max(4, Math.round(r.h * height));

        if (r.mode === 'solid') {
          if (r.corners) {
            const quad: [QuadPoint, QuadPoint, QuadPoint, QuadPoint] = [
              { x: r.corners[0].x * width, y: r.corners[0].y * height },
              { x: r.corners[1].x * width, y: r.corners[1].y * height },
              { x: r.corners[2].x * width, y: r.corners[2].y * height },
              { x: r.corners[3].x * width, y: r.corners[3].y * height },
            ];
            const ok = drawPerspectivePlateStamp(
              ctx,
              padQuadPixels(quad, 2),
              platePhoneText,
              'Daniel'
            );
            if (!ok) {
              drawBrandedPlateStamp(ctx, rx, ry, rw, rh, platePhoneText, 'Daniel');
            }
          } else {
            drawBrandedPlateStamp(ctx, rx, ry, rw, rh, platePhoneText, 'Daniel');
          }
        } else {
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
      });

      const maskedDataUrl = canvas.toDataURL('image/jpeg', 0.90);
      onSave(maskedDataUrl, sourceUrl);
    } catch {
      setErrorMsg('Não foi possível aplicar a proteção nesta imagem.');
      setIsSaving(false);
    }
  };

  const allRects = draftRect ? [...rects, draftRect] : rects;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="plate-mask-title"
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/75 backdrop-blur-xs overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 shadow-2xl overflow-hidden max-h-[94dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-xs font-medium text-blue-700 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 shrink-0" />
              Ocultar placas e telefones para clientes (original fica salvo só para você)
            </p>
            <h3 id="plate-mask-title" className="font-display text-base sm:text-lg font-bold text-slate-950 truncate mt-0.5">
              {vehicleTitle} — {photo.label}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar editor de privacidade"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Image Area */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setMaskMode('blur')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  maskMode === 'blur'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Borrar contato / faixa
              </button>
              <button
                type="button"
                onClick={() => setMaskMode('solid')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  maskMode === 'solid'
                    ? 'bg-slate-950 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-950'
                }`}
              >
                Placa Daniel ({platePhoneText})
              </button>
            </div>

            <button
              type="button"
              disabled={isDetecting}
              onClick={handleAutoDetect}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {isDetecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              {isDetecting ? 'Detectando...' : 'Detectar placas e telefones automaticamente'}
            </button>
          </div>

          <p className="text-[11px] text-slate-500">
            Arraste sobre a placa ou ajuste os 4 cantos brancos para encaixar exatamente no ângulo do para-choque.
          </p>

          <div className="flex justify-center bg-slate-950 rounded-xl overflow-hidden p-2">
            <div
              ref={containerRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="relative inline-block max-w-full select-none touch-none cursor-crosshair"
            >
              <img
                ref={imgRef}
                src={sourceUrl}
                alt={photo.label}
                draggable={false}
                crossOrigin="anonymous"
                onLoad={() => {
                  setImgLoaded(true);
                  syncDisplaySize();
                }}
                className="block max-h-[50vh] w-auto max-w-full object-contain pointer-events-none select-none"
              />
              <canvas
                ref={previewCanvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none"
              />
              {displaySize.w > 0 && displaySize.h > 0 && (
                <svg
                  viewBox={`0 0 ${displaySize.w} ${displaySize.h}`}
                  className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
                >
                  {allRects.map((rect, index) => {
                    const isDraft = Boolean(draftRect && index === allRects.length - 1);
                    if (rect.mode === 'solid') {
                      const quad = rect.corners || [
                        { x: rect.x, y: rect.y },
                        { x: rect.x + rect.w, y: rect.y },
                        { x: rect.x + rect.w, y: rect.y + rect.h },
                        { x: rect.x, y: rect.y + rect.h },
                      ];
                      const pointsAttr = quad
                        .map((c) => `${(c.x * displaySize.w).toFixed(1)},${(c.y * displaySize.h).toFixed(1)}`)
                        .join(' ');
                      return (
                        <g key={index}>
                          <polygon
                            points={pointsAttr}
                            fill="transparent"
                            stroke="#34D399"
                            strokeWidth="2"
                            strokeDasharray="5 3"
                          />
                          {!isDraft &&
                            quad.map((corner, cIdx) => (
                              <circle
                                key={cIdx}
                                cx={corner.x * displaySize.w}
                                cy={corner.y * displaySize.h}
                                r={6}
                                fill="#FFFFFF"
                                stroke="#059669"
                                strokeWidth={2.5}
                                className="pointer-events-auto cursor-grab active:cursor-grabbing"
                                onPointerDown={(e) =>
                                  handleCornerPointerDown(e, index, cIdx as 0 | 1 | 2 | 3)
                                }
                              />
                            ))}
                        </g>
                      );
                    }

                    return (
                      <rect
                        key={index}
                        x={rect.x * displaySize.w}
                        y={rect.y * displaySize.h}
                        width={rect.w * displaySize.w}
                        height={rect.h * displaySize.h}
                        fill="transparent"
                        stroke="#60A5FA"
                        strokeWidth="2"
                      />
                    );
                  })}
                </svg>
              )}
            </div>
          </div>

          {statusMsg && (
            <p className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              {statusMsg}
            </p>
          )}
          {errorMsg && (
            <p className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={rects.length === 0}
              onClick={() => setRects((prev) => prev.slice(0, -1))}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 rounded-lg cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Desfazer
            </button>
            {photo.originalDataUrl && onRestoreOriginal && (
              <button
                type="button"
                onClick={onRestoreOriginal}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-red-700 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restaurar original
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isSaving || rects.length === 0}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Salvar foto protegida
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
