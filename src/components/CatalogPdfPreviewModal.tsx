import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Layers,
  Link2,
  Loader2,
  MessageCircle,
  ScanEye,
  Send,
  Square,
  X,
} from 'lucide-react';
import type { BrokerProfile, Vehicle } from '../types';
import {
  buildWhatsAppHref,
  calculateListingPrice,
  copyTextSafely,
  formatListingPrice,
  formatMileage,
  inferVehicleCompleteness,
} from '../utils/formatters';
import {
  buildVehicleCatalogDetails,
  buildVehicleCatalogPdf,
  pickCatalogPdfPhotos,
  type CatalogPhotoOverrides,
} from '../utils/catalogPdf';
import {
  getCachedVisualCatalogSelection,
  identifyCatalogPhotosVisually,
  isCachedVisualSelectionManual,
  saveVisualCatalogSelection,
} from '../utils/catalogPhotoVision';
import {
  getPublicVehiclePhotos,
  shareOrDownloadInstagramFiles,
  triggerBlobDownload,
} from '../utils/instagramPost';

interface CatalogPdfPreviewModalProps {
  isOpen: boolean;
  vehicles: Vehicle[];
  profile: BrokerProfile;
  filterLabel?: string;
  readOnly?: boolean;
  defaultViewMode?: 'single' | 'all';
  onEnsureVehiclePhotos?: (vehicleId: string) => void | Promise<unknown>;
  onUpdateCatalogPhotos?: (vehicleId: string, slotIds: string[], locked: boolean) => void;
  onClose: () => void;
}

const SLOT_TITLES: [string, string, string] = ['Externa 1', 'Externa 2', 'Painel'];

function CatalogPageCard({
  vehicle,
  pageNumber,
  totalPages,
  profile,
  filterLabel,
  readOnly = false,
  slotOverrides,
  visionVersion,
  isAnalyzingThisVehicle,
  onSelectSlotPhoto,
}: {
  vehicle: Vehicle;
  pageNumber: number;
  totalPages: number;
  profile: BrokerProfile;
  filterLabel?: string;
  readOnly?: boolean;
  slotOverrides?: [string | undefined, string | undefined, string | undefined];
  visionVersion: number;
  isAnalyzingThisVehicle: boolean;
  onSelectSlotPhoto: (vehicleId: string, slotIndex: 0 | 1 | 2, photoUrl: string) => void;
}) {
  const [editingSlot, setEditingSlot] = useState<0 | 1 | 2 | null>(null);
  const allGalleryPhotos = useMemo(() => getPublicVehiclePhotos(vehicle), [vehicle]);
  const photos = useMemo(
    () => pickCatalogPdfPhotos(vehicle, slotOverrides),
    // visionVersion intentionally triggers refresh when visual selection cache updates
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [vehicle, slotOverrides, visionVersion]
  );
  const details = useMemo(() => buildVehicleCatalogDetails(vehicle), [vehicle]);
  const listingPrice = calculateListingPrice(vehicle);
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

  const waHref = buildWhatsAppHref(
    profile.whatsappNumber,
    `Olá! Vi o catálogo em PDF e tenho interesse no ${vehicle.brand} ${vehicle.model} ${vehicle.year} (${formatListingPrice(listingPrice)}). Pode me enviar mais detalhes?`
  );

  const specsLine = [
    formatMileage(vehicle.mileage),
    vehicle.transmission,
    vehicle.fuel,
    vehicle.color,
    vehicle.city,
  ]
    .filter(Boolean)
    .join(' · ');

  const canSwapPhotos = !readOnly && allGalleryPhotos.length > 1;

  // Close slot picker when changing vehicle
  useEffect(() => {
    setEditingSlot(null);
  }, [vehicle.id]);

  return (
    <article className="bg-white rounded-2xl border border-slate-300 shadow-lg overflow-hidden w-full max-w-[680px] mx-auto">
      {/* PDF Top Header Band */}
      <div className="bg-slate-950 border-b-[3px] border-emerald-500 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display text-sm sm:text-base font-bold text-white truncate">
            {profile.brandName}
          </p>
          <p className="text-[11px] text-slate-300 truncate">
            Catálogo de Estoque (2 externas + 1 painel) · {totalPages} veículo
            {totalPages === 1 ? '' : 's'}
            {filterLabel ? ` · ${filterLabel}` : ''}
          </p>
        </div>
        <a
          href={buildWhatsAppHref(
            profile.whatsappNumber,
            `Olá! Vi o catálogo em PDF da ${profile.brandName} e gostaria de atendimento.`
          )}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors whitespace-nowrap"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          {profile.whatsappNumber}
        </a>
      </div>

      {/* PDF Card Body */}
      <div className="p-3 sm:p-5 space-y-3 sm:space-y-4">
        {isAnalyzingThisVehicle && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-blue-50 border border-blue-200 text-xs font-medium text-blue-900">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700 shrink-0" />
            Analisando as imagens deste veículo para escolher 2 externas diferentes + painel inteiro...
          </div>
        )}

        {/* Photos Layout matching PDF 1:1 (Externa 1 on top + Externa 2 & Painel side-by-side below, natural aspect ratio) */}
        <div className="space-y-2.5">
          {/* Photo 1: Hero Externa 1 */}
          <div className="relative w-full aspect-[16/9] sm:aspect-[2/1] bg-slate-50 border border-slate-200 rounded-xl overflow-hidden flex items-center justify-center p-1">
            {photos[0] ? (
              <img
                src={photos[0].dataUrl}
                alt={`${vehicle.brand} ${vehicle.model} - Externa 1`}
                className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg"
              />
            ) : (
              <span className="text-xs text-slate-400">Sem foto disponível</span>
            )}
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-950/90 text-white text-[10px] font-bold tracking-wide">
              Externa 1
            </span>
            {canSwapPhotos && (
              <button
                type="button"
                onClick={() => setEditingSlot((prev) => (prev === 0 ? null : 0))}
                className={`absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                  editingSlot === 0
                    ? 'bg-blue-700 text-white'
                    : 'bg-white/95 hover:bg-white text-slate-800 border border-slate-300 shadow-xs'
                }`}
              >
                <Camera className="w-3 h-3" />
                Trocar
              </button>
            )}
          </div>

          {/* Photo 2 & 3: Externa 2 + Painel */}
          <div className="grid grid-cols-2 gap-2.5">
            {([1, 2] as const).map((slotIdx) => {
              const photo = photos[slotIdx];
              const slotTitle = SLOT_TITLES[slotIdx];
              return (
                <div
                  key={slotIdx}
                  className="relative w-full aspect-[4/3] bg-slate-50 border border-slate-200 rounded-xl overflow-hidden flex items-center justify-center p-1"
                >
                  {photo ? (
                    <img
                      src={photo.dataUrl}
                      alt={`${vehicle.brand} ${vehicle.model} - ${slotTitle}`}
                      className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg"
                    />
                  ) : (
                    <span className="text-[11px] text-slate-400 text-center px-2">
                      Sem foto disponível
                    </span>
                  )}
                  <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-950/90 text-white text-[10px] font-bold tracking-wide">
                    {slotTitle}
                  </span>
                  {canSwapPhotos && (
                    <button
                      type="button"
                      onClick={() => setEditingSlot((prev) => (prev === slotIdx ? null : slotIdx))}
                      className={`absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold transition-colors cursor-pointer ${
                        editingSlot === slotIdx
                          ? 'bg-blue-700 text-white'
                          : 'bg-white/95 hover:bg-white text-slate-800 border border-slate-300 shadow-xs'
                      }`}
                    >
                      <Camera className="w-3 h-3" />
                      Trocar
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Quick 1-Tap Photo Picker Strip when user clicks "Trocar" on Externa 1, Externa 2, or Painel */}
          {editingSlot !== null && canSwapPhotos && (
            <div className="bg-blue-50/80 border border-blue-200 rounded-xl p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-blue-950">
                  Escolha a foto para <span className="underline">{SLOT_TITLES[editingSlot]}</span>:
                </p>
                <button
                  type="button"
                  onClick={() => setEditingSlot(null)}
                  className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 cursor-pointer"
                >
                  Fechar
                </button>
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5">
                {allGalleryPhotos.map((item, idx) => {
                  const isCurrent = photos[editingSlot]?.dataUrl === item.url;
                  return (
                    <button
                      key={`${item.url.slice(0, 32)}-${idx}`}
                      type="button"
                      onClick={() => {
                        onSelectSlotPhoto(vehicle.id, editingSlot, item.url);
                        setEditingSlot(null);
                      }}
                      title={item.label}
                      className={`relative aspect-[4/3] rounded-lg overflow-hidden bg-white border-2 p-0.5 flex items-center justify-center cursor-pointer transition-all ${
                        isCurrent
                          ? 'border-emerald-600 ring-2 ring-emerald-200'
                          : 'border-slate-200 hover:border-blue-500'
                      }`}
                    >
                      <img
                        src={item.url}
                        alt={item.label}
                        className="max-w-full max-h-full w-auto h-auto object-contain"
                      />
                      <span className="absolute bottom-0 inset-x-0 bg-slate-950/75 text-white text-[9px] px-1 py-0.5 truncate text-center">
                        {idx + 1}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Vehicle Info & Pricing */}
        <div className="space-y-2 pt-1">
          <p className="text-[11px] font-bold uppercase tracking-wide text-blue-700">
            {vehicle.brand} · ANO {vehicle.year} · {vehicle.bodyType} · {completenessLabel}
          </p>

          <h3 className="font-display text-lg sm:text-2xl font-bold text-slate-950 leading-tight">
            {`${vehicle.model} ${vehicle.version}`.trim() || vehicle.brand}
          </h3>

          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-display text-2xl sm:text-3xl font-extrabold text-emerald-600 tabular-nums">
              {formatListingPrice(listingPrice)}
            </span>
            <span className="text-xs text-emerald-800 font-bold">
              Financiamos · Entrada no cartão em até 12x
            </span>
          </div>

          <p className="text-xs sm:text-sm font-semibold text-slate-700">{specsLine}</p>

          {/* Complete Vehicle Equipment & Description */}
          <div className="border-t border-slate-200 pt-2.5 space-y-2">
            {details.equipmentTags.length > 0 && (
              <p className="text-xs sm:text-sm text-slate-900 leading-relaxed">
                <span className="font-bold text-slate-950">Contém: </span>
                {details.equipmentTags.join(' · ')}
              </p>
            )}
            {details.extraDescriptions.length > 0 && (
              <div className="space-y-1">
                {details.extraDescriptions.map((desc, idx) => (
                  <p key={idx} className="text-xs sm:text-sm text-slate-700 leading-snug">
                    - {desc}
                  </p>
                ))}
              </div>
            )}
          </div>

          {/* Always-Exposed Financing & Credit Card 12x Conditions Box */}
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-center space-y-0.5">
            <p className="text-xs sm:text-sm font-bold text-emerald-900">
              {details.financingHeadline}
            </p>
            <p className="text-[11px] sm:text-xs font-medium text-teal-800">
              {details.conditionsSubline}
            </p>
          </div>
        </div>

        {/* Clickable WhatsApp CTA */}
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold tracking-wide transition-colors text-center"
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          FALAR NO WHATSAPP SOBRE ESTE VEÍCULO · {profile.whatsappNumber}
        </a>
      </div>

      {/* PDF Footer Band */}
      <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-500">
        <span className="truncate">
          {profile.city} · Toque no botão verde para falar no WhatsApp
        </span>
        <span className="font-bold text-slate-700 whitespace-nowrap">
          Pág. {pageNumber}/{totalPages}
        </span>
      </div>
    </article>
  );
}

export function CatalogPdfPreviewModal({
  isOpen,
  vehicles,
  profile,
  filterLabel,
  readOnly = false,
  defaultViewMode = 'single',
  onEnsureVehiclePhotos,
  onUpdateCatalogPhotos,
  onClose,
}: CatalogPdfPreviewModalProps) {
  const catalogVehicles = useMemo(
    () => vehicles.filter((v) => v.status !== 'sold'),
    [vehicles]
  );

  const [currentIndex, setCurrentIndex] = useState(0);
  const [viewMode, setViewMode] = useState<'single' | 'all'>(defaultViewMode);
  const [catalogLinkCopied, setCatalogLinkCopied] = useState(false);
  const [photoOverrides, setPhotoOverrides] = useState<CatalogPhotoOverrides>({});
  const [visionVersion, setVisionVersion] = useState(0);
  const [analyzingVehicleId, setAnalyzingVehicleId] = useState<string | null>(null);
  const [isBatchAnalyzing, setIsBatchAnalyzing] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setViewMode(defaultViewMode);
    }
  }, [isOpen, defaultViewMode]);

  const attemptedVisionIdsRef = useRef<Set<string>>(new Set());
  const cachedFileRef = useRef<{
    signature: string;
    file: File;
    pageCount: number;
    vehicleCount: number;
  } | null>(null);

  const overridesSignature = useMemo(() => JSON.stringify(photoOverrides), [photoOverrides]);

  const catalogSignature = useMemo(
    () =>
      `${filterLabel || ''}|${visionVersion}|${overridesSignature}|${catalogVehicles
        .map((v) => `${v.id}:${v.photos?.length ?? 0}`)
        .join(',')}`,
    [catalogVehicles, filterLabel, visionVersion, overridesSignature]
  );

  const safeIndex = Math.min(currentIndex, Math.max(0, catalogVehicles.length - 1));
  const activeVehicle = catalogVehicles[safeIndex];

  // Hydrate lazy-loaded cloud photos AND visually classify the active vehicle by its actual images
  useEffect(() => {
    if (!isOpen || !activeVehicle) return;
    let cancelled = false;

    const run = async () => {
      let targetVehicle = activeVehicle;
      if (
        onEnsureVehiclePhotos &&
        !targetVehicle.cloudGalleryLoaded &&
        (targetVehicle.photos?.length ?? 0) <= 1
      ) {
        try {
          const hydrated = await onEnsureVehiclePhotos(targetVehicle.id);
          if (hydrated && typeof hydrated === 'object' && 'id' in (hydrated as Vehicle)) {
            targetVehicle = hydrated as Vehicle;
          }
        } catch {
          // Ignore hydration failure
        }
      }

      if (cancelled) return;
      const photoCount = getPublicVehiclePhotos(targetVehicle).length;
      if (photoCount < 2) return;
      if (
        isCachedVisualSelectionManual(targetVehicle) ||
        (targetVehicle.catalogPhotoSlotIds && targetVehicle.catalogPhotoSlotIds.filter(Boolean).length >= 2) ||
        getCachedVisualCatalogSelection(targetVehicle)
      ) {
        return;
      }

      const attemptKey = `${targetVehicle.id}:${photoCount}`;
      if (attemptedVisionIdsRef.current.has(attemptKey)) return;
      attemptedVisionIdsRef.current.add(attemptKey);

      setAnalyzingVehicleId(targetVehicle.id);
      const outcome = await identifyCatalogPhotosVisually(targetVehicle);
      if (!cancelled) {
        setAnalyzingVehicleId((curr) => (curr === targetVehicle.id ? null : curr));
        if (outcome.urls) {
          setVisionVersion((v) => v + 1);
          if (outcome.slotIds && onUpdateCatalogPhotos) {
            onUpdateCatalogPhotos(
              targetVehicle.id,
              outcome.slotIds.map((s) => s || ''),
              false
            );
          }
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeVehicle, onEnsureVehiclePhotos, onUpdateCatalogPhotos]);

  // Reset modal navigation when opening
  useEffect(() => {
    if (!isOpen) return;
    setCurrentIndex(0);
    setFeedback(null);
  }, [isOpen]);

  // Invalidate cached PDF file when photos, visual selection, or overrides change
  useEffect(() => {
    if (cachedFileRef.current?.signature !== catalogSignature) {
      cachedFileRef.current = null;
    }
  }, [catalogSignature]);

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (viewMode === 'single' && e.key === 'ArrowRight') {
        setCurrentIndex((prev) => Math.min(catalogVehicles.length - 1, prev + 1));
      } else if (viewMode === 'single' && e.key === 'ArrowLeft') {
        setCurrentIndex((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, viewMode, catalogVehicles.length]);

  if (!isOpen) return null;

  const handleSelectSlotPhoto = (
    vehicleId: string,
    slotIndex: 0 | 1 | 2,
    photoUrl: string
  ) => {
    const targetVehicle = catalogVehicles.find((v) => v.id === vehicleId);
    let persistedSlotIds: string[] | null = null;
    setPhotoOverrides((prev) => {
      const currentPhotos = targetVehicle
        ? pickCatalogPdfPhotos(targetVehicle, prev[vehicleId])
        : [];
      const nextTriple: [string | undefined, string | undefined, string | undefined] = [
        prev[vehicleId]?.[0] ?? currentPhotos[0]?.dataUrl,
        prev[vehicleId]?.[1] ?? currentPhotos[1]?.dataUrl,
        prev[vehicleId]?.[2] ?? currentPhotos[2]?.dataUrl,
      ];
      nextTriple[slotIndex] = photoUrl;
      if (targetVehicle) {
        const slotIds = saveVisualCatalogSelection(targetVehicle, nextTriple, { manual: true });
        persistedSlotIds = slotIds.map((s) => s || '');
      }
      return {
        ...prev,
        [vehicleId]: nextTriple,
      };
    });
    if (persistedSlotIds && onUpdateCatalogPhotos) {
      onUpdateCatalogPhotos(vehicleId, persistedSlotIds, true);
    }
    setVisionVersion((v) => v + 1);
  };

  const handleAnalyzeAllByImages = async () => {
    if (isBatchAnalyzing || isGenerating || catalogVehicles.length === 0) return;
    setIsBatchAnalyzing(true);
    setBatchProgress({ done: 0, total: catalogVehicles.length });
    setFeedback(null);

    let updatedCount = 0;
    let preservedManualCount = 0;
    let rateLimited = false;

    try {
      for (let i = 0; i < catalogVehicles.length; i++) {
        let vehicle = catalogVehicles[i];
        setBatchProgress({ done: i + 1, total: catalogVehicles.length });

        // Never overwrite manual choices curated by the broker
        if (isCachedVisualSelectionManual(vehicle)) {
          preservedManualCount += 1;
          continue;
        }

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
            // Continue with current vehicle
          }
        }

        if (getPublicVehiclePhotos(vehicle).length < 2) continue;

        const outcome = await identifyCatalogPhotosVisually(vehicle, { force: true });
        if (outcome.rateLimited) {
          rateLimited = true;
          setFeedback({
            tone: 'info',
            message: `Identificamos ${updatedCount} veículo(s) pelas imagens. ${outcome.error || 'Aguarde alguns segundos para continuar os demais.'}`,
          });
          break;
        }
        if (outcome.urls) {
          updatedCount += 1;
          setVisionVersion((v) => v + 1);
          if (outcome.slotIds && onUpdateCatalogPhotos) {
            onUpdateCatalogPhotos(
              vehicle.id,
              outcome.slotIds.map((s) => s || ''),
              false
            );
          }
        }
      }

      if (!rateLimited) {
        const preservedNote =
          preservedManualCount > 0
            ? ` (${preservedManualCount} veículo(s) com troca manual foram mantidos intactos)`
            : '';
        setFeedback({
          tone: 'success',
          message: `Fotos verificadas pelas imagens em ${updatedCount} veículo(s) (2 externas diferentes + painel inteiro)!${preservedNote}`,
        });
      }
    } finally {
      setIsBatchAnalyzing(false);
      setBatchProgress(null);
    }
  };

  const getOrBuildPdf = async () => {
    if (cachedFileRef.current && cachedFileRef.current.signature === catalogSignature) {
      return cachedFileRef.current;
    }
    const result = await buildVehicleCatalogPdf({
      vehicles: catalogVehicles,
      profile,
      filterLabel,
      photoOverrides,
      useVisualSelection: true,
      onEnsureVehiclePhotos,
      onProgress: (done, total) => setProgress({ done, total }),
    });
    cachedFileRef.current = {
      signature: catalogSignature,
      ...result,
    };
    setVisionVersion((v) => v + 1);
    return cachedFileRef.current;
  };

  const handleAction = async (mode: 'download' | 'share') => {
    if (catalogVehicles.length === 0 || isGenerating || isBatchAnalyzing) return;
    setIsGenerating(true);
    setProgress({ done: 0, total: catalogVehicles.length });
    setFeedback(null);

    try {
      const { file, pageCount, vehicleCount } = await getOrBuildPdf();

      if (mode === 'download') {
        triggerBlobDownload(file, file.name);
        setFeedback({
          tone: 'success',
          message: `Catálogo PDF baixado (${vehicleCount} veículos · ${pageCount} páginas). Pronto para enviar no WhatsApp ou Facebook.`,
        });
      } else {
        const res = await shareOrDownloadInstagramFiles({
          files: [file],
          caption: `Catálogo atualizado — ${profile.brandName} (${vehicleCount} veículos). Toque no botão do WhatsApp no veículo de interesse: ${profile.whatsappNumber}`,
          title: `Catálogo de Veículos — ${profile.brandName}`,
        });
        setFeedback({
          tone: 'success',
          message:
            res.mode === 'shared'
              ? `Catálogo PDF enviado para o menu de compartilhamento (${vehicleCount} veículos).`
              : `Catálogo PDF baixado (${vehicleCount} veículos · ${pageCount} páginas). Agora é só anexar no WhatsApp ou grupo do Facebook.`,
        });
      }
    } catch (err) {
      setFeedback({
        tone: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Não foi possível gerar o catálogo em PDF agora.',
      });
    } finally {
      setIsGenerating(false);
      setProgress(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Prévia do Catálogo em PDF"
    >
      <div className="bg-slate-100 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[94vh] flex flex-col overflow-hidden border border-slate-300">
        {/* Sticky Modal Header */}
        <div className="bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-slate-950 truncate">
                Prévia do Catálogo PDF ({catalogVehicles.length} veículo
                {catalogVehicles.length === 1 ? '' : 's'})
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                Identificação pelas imagens (2 externas diferentes + painel inteiro)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Copy direct /catalogo link */}
            {!readOnly && (
              <button
                type="button"
                onClick={async () => {
                  const catalogUrl = `${window.location.origin}/catalogo`;
                  const ok = await copyTextSafely(catalogUrl);
                  if (ok) {
                    setCatalogLinkCopied(true);
                    setTimeout(() => setCatalogLinkCopied(false), 2400);
                    const isAiStudioPreview = /\.run\.app$/i.test(window.location.hostname) && /^ais-(dev|pre)-/i.test(window.location.hostname);
                    setFeedback({
                      tone: 'info',
                      message: isAiStudioPreview
                        ? `Link copiado (${catalogUrl}). Para abrir no celular sem tela de verificação do Google, publique o app (ex.: Vercel) e use /catalogo no seu domínio.`
                        : `Link direto do catálogo copiado (${catalogUrl})! Pode colar direto nos grupos, WhatsApp e bio do Instagram.`,
                    });
                  }
                }}
                title="Copiar link direto do catálogo (/catalogo)"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                {catalogLinkCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    Link copiado!
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Link do catálogo</span>
                    <span className="sm:hidden">Link</span>
                  </>
                )}
              </button>
            )}

            {/* Re-analyze all vehicles visually by actual image content (broker only) */}
            {!readOnly && (
              <button
                type="button"
                disabled={isBatchAnalyzing || isGenerating || catalogVehicles.length === 0}
                onClick={handleAnalyzeAllByImages}
                title="Analisar visualmente as imagens de todos os veículos (ignorando nomes errados)"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                {isBatchAnalyzing ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    {batchProgress
                      ? `Analisando ${batchProgress.done}/${batchProgress.total}...`
                      : 'Analisando...'}
                  </>
                ) : (
                  <>
                    <ScanEye className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Identificar pelas imagens</span>
                    <span className="sm:hidden">Analisar</span>
                  </>
                )}
              </button>
            )}

            {/* Mode switch: Single page vs All pages */}
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('single')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'single'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Square className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Por página</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('all')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'all'
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Ver todas</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar prévia do catálogo"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Toolbar (Single Page Mode) */}
        {viewMode === 'single' && catalogVehicles.length > 1 && (
          <div className="bg-white border-b border-slate-200 px-3 sm:px-4 py-2 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              disabled={safeIndex === 0}
              onClick={() => setCurrentIndex((prev) => Math.max(0, prev - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              Anterior
            </button>

            <div className="flex items-center gap-2 min-w-0 flex-1 justify-center">
              <select
                aria-label="Escolher página do catálogo"
                value={safeIndex}
                onChange={(e) => setCurrentIndex(Number(e.target.value))}
                className="max-w-[240px] sm:max-w-sm truncate px-2.5 py-1.5 text-xs font-semibold bg-slate-50 border border-slate-300 rounded-lg text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-600 cursor-pointer"
              >
                {catalogVehicles.map((v, idx) => (
                  <option key={v.id} value={idx}>
                    Pág. {idx + 1}/{catalogVehicles.length} — {v.brand} {v.model} {v.year}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              disabled={safeIndex >= catalogVehicles.length - 1}
              onClick={() =>
                setCurrentIndex((prev) => Math.min(catalogVehicles.length - 1, prev + 1))
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] text-xs font-bold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
            >
              Próximo
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Scrollable Preview Canvas */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-5">
          {catalogVehicles.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
              Nenhum veículo publicado disponível para exibir no catálogo.
            </div>
          ) : viewMode === 'single' && activeVehicle ? (
            <CatalogPageCard
              vehicle={activeVehicle}
              pageNumber={safeIndex + 1}
              totalPages={catalogVehicles.length}
              profile={profile}
              filterLabel={filterLabel}
              readOnly={readOnly}
              slotOverrides={photoOverrides[activeVehicle.id]}
              visionVersion={visionVersion}
              isAnalyzingThisVehicle={analyzingVehicleId === activeVehicle.id}
              onSelectSlotPhoto={handleSelectSlotPhoto}
            />
          ) : (
            <div className="space-y-6">
              {catalogVehicles.map((vehicle, idx) => (
                <CatalogPageCard
                  key={vehicle.id}
                  vehicle={vehicle}
                  pageNumber={idx + 1}
                  totalPages={catalogVehicles.length}
                  profile={profile}
                  filterLabel={filterLabel}
                  readOnly={readOnly}
                  slotOverrides={photoOverrides[vehicle.id]}
                  visionVersion={visionVersion}
                  isAnalyzingThisVehicle={analyzingVehicleId === vehicle.id}
                  onSelectSlotPhoto={handleSelectSlotPhoto}
                />
              ))}
            </div>
          )}
        </div>

        {/* Sticky Footer with Download & Share */}
        <div className="bg-white border-t border-slate-200 px-4 py-3 space-y-2.5 shrink-0">
          {feedback && (
            <div
              className={`px-3 py-2 rounded-lg text-xs font-medium flex items-center gap-2 border ${
                feedback.tone === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : feedback.tone === 'error'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : 'bg-blue-50 border-blue-200 text-blue-900'
              }`}
            >
              {feedback.tone === 'success' && (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span>{feedback.message}</span>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            <button
              type="button"
              onClick={onClose}
              className="order-3 sm:order-1 min-h-[42px] px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors cursor-pointer"
            >
              Fechar
            </button>

            <div className="order-1 sm:order-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <button
                type="button"
                disabled={isGenerating || isBatchAnalyzing || catalogVehicles.length === 0}
                onClick={() => handleAction('share')}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    {progress
                      ? `Gerando PDF (${progress.done}/${progress.total})...`
                      : 'Gerando PDF...'}
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4 shrink-0" />
                    Compartilhar no WhatsApp
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={isGenerating || isBatchAnalyzing || catalogVehicles.length === 0}
                onClick={() => handleAction('download')}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-bold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-xl transition-colors cursor-pointer"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    {progress
                      ? `Gerando (${progress.done}/${progress.total})...`
                      : 'Gerando...'}
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4 shrink-0" />
                    Baixar Catálogo PDF
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
